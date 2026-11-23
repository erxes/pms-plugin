import type * as Sdk from '@erxes/plugin-sdk';
import { DeliveredEvent } from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { payInvoice } from '#/test/fake-payments.ts';
import {
  clientAs,
  daysFromNow,
  eventsOf,
  hotel,
  letHoldsRunOut,
  newOrg,
  NIGHT,
} from '#/test/helpers.ts';
import { servedApp, websiteCaller, websiteKey } from '#/test/website.ts';
import { Booked, booker, depositPlan, guest, Hold, holdFor } from '#/test/booking.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreEvent: (authorization: string | undefined, body: string) =>
      authorization === 'Bearer event'
        ? Promise.resolve(sdk.DeliveredEvent.parse(JSON.parse(body)))
        : Promise.reject(new Error('invalid signature')),
  };
});

const address = servedApp();
const call = websiteCaller(address);

const paidInCore = async (org: string, invoiceId: string) => {
  payInvoice(org, invoiceId);

  const at = new Date().toISOString();
  const id = `paid-${invoiceId}`;

  const event = DeliveredEvent.parse({
    id,
    type: 'core.payment.paid',
    organizationId: org,
    createdAt: at,
    data: {
      id,
      source: 'core',
      type: 'core.payment.paid',
      version: 1,
      payload: { invoiceId, referenceType: 'pms_folio' },
      summary: null,
      link: null,
      subjectType: null,
      subjectId: null,
      entityType: null,
      entityId: null,
      actorType: 'user',
      actorId: 'someone',
      occurredAt: at,
      createdAt: at,
    },
  });

  const response = await fetch(`${address()}/api/events`, {
    method: 'POST',
    headers: { authorization: 'Bearer event', 'content-type': 'application/json' },
    body: JSON.stringify(event),
  });

  expect(response.status).toBeLessThan(300);
};

const book = booker(call);

describe('website booking', () => {
  it('holds the last room once when five websites ask at the same moment', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const key = await websiteKey(client, place.property.id);

    const answers = await Promise.all(
      [1, 2, 3, 4, 5].map((n) => call('/holds', key, holdFor(place, `race-key-${n}`))),
    );

    expect(answers.filter((answer) => answer.status === 200)).toHaveLength(1);
    expect(answers.filter((answer) => answer.status === 409)).toHaveLength(4);
    expect(answers.find((answer) => answer.status === 409)?.body).toMatchObject({
      code: 'NO_AVAILABILITY',
    });
  });

  it('stops keeping the room once a hold runs out', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const key = await websiteKey(client, place.property.id);
    const hold = Hold.parse((await call('/holds', key, holdFor(place, 'runs-out'))).body);

    await letHoldsRunOut(org);

    const late = await call('/reservations', key, {
      holdId: hold.id,
      ratePlanId: place.plan.id,
      guest,
      idempotencyKey: 'late-booking',
    });

    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({ code: 'HOLD_GONE' });
    expect((await call('/holds', key, holdFor(place, 'next-guest'))).status).toBe(200);
  });

  it('makes one reservation however often the same call is repeated', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const key = await websiteKey(client, place.property.id);
    const hold = Hold.parse((await call('/holds', key, holdFor(place, 'once-only'))).body);

    const body = {
      holdId: hold.id,
      ratePlanId: place.plan.id,
      guest,
      idempotencyKey: 'same-call-key',
    };

    const answers = await Promise.all([1, 2, 3].map(() => call('/reservations', key, body)));
    const numbers = answers.map((answer) => Booked.parse(answer.body).number);
    const codes = answers.map((answer) => Booked.parse(answer.body).code);

    expect(new Set(numbers).size).toBe(1);
    expect(new Set(codes).size).toBe(1);
    expect((await client.reservation.list({})).items).toHaveLength(1);
  });

  it('confirms at once when the rate plan asks no deposit', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const key = await websiteKey(client, place.property.id);
    const booked = await book(key, place, place.plan.id, 'no-deposit');

    expect(booked.status).toBe(200);
    expect(booked.body).toMatchObject({
      status: 'confirmed',
      totalAmount: 2 * NIGHT,
      depositAmount: 0,
      paid: 0,
    });
  });

  it('keeps a deposit booking pending until core says the deposit is paid', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const plan = await depositPlan(client, place, 30);
    const key = await websiteKey(client, place.property.id);
    const { code } = Booked.parse((await book(key, place, plan.id, 'deposit')).body);
    const lookup = { code, email: guest.email };

    expect((await call('/reservations/lookup', key, lookup)).body).toMatchObject({
      status: 'pending',
      depositAmount: Math.round(2 * NIGHT * 0.3),
    });

    const first = await call('/reservations/pay', key, lookup);
    const again = await call('/reservations/pay', key, lookup);

    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ amount: Math.round(2 * NIGHT * 0.3) });

    const folio = await client.folio.list({});
    const payments = await client.folio.get({ id: folio.items[0]?.id ?? '' });

    expect(again.status).toBe(200);
    expect(payments.payments).toHaveLength(1);

    await paidInCore(org, payments.payments[0]?.invoiceId ?? '');

    expect((await call('/reservations/lookup', key, lookup)).body).toMatchObject({
      status: 'confirmed',
      paid: Math.round(2 * NIGHT * 0.3),
    });
  });

  it('confirms once and counts the deposit once when core delivers the payment twice at once', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const plan = await depositPlan(client, place, 30);
    const key = await websiteKey(client, place.property.id);
    const { code } = Booked.parse((await book(key, place, plan.id, 'twice')).body);
    const lookup = { code, email: guest.email };

    await call('/reservations/pay', key, lookup);

    const folio = (await client.folio.list({})).items[0];

    const invoiceId =
      (await client.folio.get({ id: folio?.id ?? '' })).payments[0]?.invoiceId ?? '';

    await Promise.all([paidInCore(org, invoiceId), paidInCore(org, invoiceId)]);

    expect((await call('/reservations/lookup', key, lookup)).body).toMatchObject({
      status: 'confirmed',
      paid: Math.round(2 * NIGHT * 0.3),
    });
    expect(
      (await eventsOf(org)).filter((event) => event.type === 'pms.reservation.confirmed'),
    ).toHaveLength(1);
  });

  it('takes no money once the room is no longer kept', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const plan = await depositPlan(client, place, 30);
    const key = await websiteKey(client, place.property.id);
    const { code } = Booked.parse((await book(key, place, plan.id, 'late-pay')).body);

    await letHoldsRunOut(org);

    const refused = await call('/reservations/pay', key, { code, email: guest.email });

    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'HOLD_GONE' });
  });

  it('puts the copy of a website booking on channel direct', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const key = await websiteKey(client, place.property.id);

    expect((await book(key, place, place.plan.id, 'copy0001')).status).toBe(200);

    const [original] = (await client.reservation.list({})).items;

    expect(original?.channel).toBe('website');
    await expect(client.reservation.duplicate({ id: original?.id ?? '' })).resolves.toMatchObject({
      channel: 'direct',
    });
  });
});

describe('website lookup and cancel', () => {
  it('finds a booking only with its code and the email typed when booking, and shows nothing internal', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const key = await websiteKey(client, place.property.id);
    const other = clientAs(newOrg());
    const otherPlace = await hotel(other);
    const otherKey = await websiteKey(other, otherPlace.property.id);
    const { code } = Booked.parse((await book(key, place, place.plan.id, 'find')).body);

    expect((await call('/reservations/lookup', key, { code, email: 'x@example.com' })).status).toBe(
      404,
    );
    expect(
      (await call('/reservations/lookup', otherKey, { code, email: guest.email })).status,
    ).toBe(404);

    const found = await call('/reservations/lookup', key, { code, email: 'SARAA@example.com' });

    expect(found.status).toBe(200);

    const text = JSON.stringify(found.body);

    for (const internal of [
      'customerId',
      'createdBy',
      'notes',
      'roomId',
      'orgId',
      'rateId',
      '"id"',
    ]) {
      expect(text).not.toContain(internal);
    }
  });

  it('cancels by code and email, charging what the rate plan says', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const plan = await depositPlan(client, place, 0);
    const key = await websiteKey(client, place.property.id);
    const { code } = Booked.parse((await book(key, place, plan.id, 'cancel')).body);
    const lookup = { code, email: guest.email };

    expect((await call('/reservations/lookup', key, lookup)).body).toMatchObject({
      status: 'confirmed',
      cancellationFee: NIGHT,
    });

    const cancelled = await call('/reservations/cancel', key, lookup);

    expect(cancelled.body).toMatchObject({ status: 'cancelled' });
    expect(
      (
        await call(
          '/availability?propertyId=' +
            place.property.id +
            `&checkIn=${daysFromNow(10)}&checkOut=${daysFromNow(12)}`,
          key,
        )
      ).body,
    ).toMatchObject({
      items: [{ available: 1 }],
    });
  });

  it('answers 403 for booking calls while booking is off', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const key = await websiteKey(client, place.property.id, { access: ['availability'] });

    expect((await call('/holds', key, holdFor(place, 'booking-off'))).status).toBe(403);
  });
});
