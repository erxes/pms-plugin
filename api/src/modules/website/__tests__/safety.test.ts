import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { Booked, booker, depositPlan, guest, Hold, holdFor } from '#/test/booking.ts';
import { coreInvoice, payableInvoices } from '#/test/fake-payments.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

const call = websiteCaller(servedApp());
const book = booker(call);

describe('website booking safety', () => {
  it('asks for one invoice when the guest presses pay several times at once', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const plan = await depositPlan(client, place, 30);
    const key = await websiteKey(client, place.property.id);
    const { code } = Booked.parse((await book(key, place, plan.id, 'pay-race')).body);

    const answers = await Promise.all(
      [1, 2, 3, 4].map(() => call('/reservations/pay', key, { code, email: guest.email })),
    );

    const folio = (await client.folio.list({ propertyId: place.property.id })).items[0];

    const { payments } = await client.folio.get({ id: folio?.id ?? '' });

    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 200]);
    expect(payments).toHaveLength(1);
    expect(payableInvoices(org).map((invoice) => invoice.id)).toEqual([payments[0]?.invoiceId]);
  });

  it('never lets an invoice stay payable past the time the room is kept', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const plan = await depositPlan(client, place, 30);
    const key = await websiteKey(client, place.property.id);
    const { code } = Booked.parse((await book(key, place, plan.id, 'short-keep')).body);

    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_reservations set held_until = now() + interval '5 minutes'`),
    );
    await call('/reservations/pay', key, { code, email: guest.email });

    const folio = (await client.folio.list({ propertyId: place.property.id })).items[0];
    const [payment] = (await client.folio.get({ id: folio?.id ?? '' })).payments;

    expect(coreInvoice(org, payment?.invoiceId ?? '')?.expiresInMinutes).toBeLessThanOrEqual(5);
  });

  it('asks through the property’s first gateway and its eBarimt config', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const plan = await depositPlan(client, place, 30);
    const key = await websiteKey(client, place.property.id);

    await client.property.setPayments({
      propertyId: place.property.id,
      gatewayIds: ['stripe-1', 'qpay-1'],
      ebarimtId: 'ebarimt-1',
    });

    const { code } = Booked.parse((await book(key, place, plan.id, 'routed')).body);

    await call('/reservations/pay', key, { code, email: guest.email });

    const [invoice] = payableInvoices(org);

    expect(invoice).toMatchObject({ gatewayId: 'stripe-1', ebarimtId: 'ebarimt-1' });
  });

  it('keeps each guest to their own booking when two share a phone number', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const key = await websiteKey(client, place.property.id);

    const reserveAs = async (email: string, tag: string) => {
      const hold = Hold.parse((await call('/holds', key, holdFor(place, `hold-${tag}`))).body);

      return Booked.parse(
        (
          await call('/reservations', key, {
            holdId: hold.id,
            ratePlanId: place.plan.id,
            guest: { firstName: 'Same', email, phone: '99112233' },
            idempotencyKey: `reserve-${tag}`,
          })
        ).body,
      );
    };

    await reserveAs('first@example.com', 'phone-a');

    const second = await reserveAs('second@example.com', 'phone-b');

    expect(
      (await call('/reservations/lookup', key, { code: second.code, email: 'second@example.com' }))
        .status,
    ).toBe(200);
    expect(
      (await call('/reservations/lookup', key, { code: second.code, email: 'first@example.com' }))
        .status,
    ).toBe(404);
  });

  it('refuses an idempotencyKey used again for another hold', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const key = await websiteKey(client, place.property.id);

    await book(key, place, place.plan.id, 'reused');

    const other = Hold.parse(
      (await call('/holds', key, holdFor(place, 'other-dates', 20, 22))).body,
    );

    const reused = await call('/reservations', key, {
      holdId: other.id,
      ratePlanId: place.plan.id,
      guest,
      idempotencyKey: 'reserve-reused',
    });

    expect(reused.status).toBe(409);
    expect(reused.body).toMatchObject({ code: 'TAKEN', data: { field: 'idempotencyKey' } });
  });
});
