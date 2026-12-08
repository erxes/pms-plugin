import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { config } from '#/config.ts';
import { Booked, booker, depositPlan, guest, Hold, holdFor } from '#/test/booking.ts';
import { addCustomer, coreCustomers } from '#/test/fake-core.ts';
import { setPlanAccess } from '#/test/fake-saas.ts';
import { clientAs, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';
import { payableInvoices, payInvoice } from '#/test/fake-payments.ts';
import { fakeCustomerTokens } from '#/test/session.ts';
import { sender, servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

const address = servedApp();
const call = websiteCaller(address);
const send = sender(address);
const book = booker(call);

let tokenFor: Awaited<ReturnType<typeof fakeCustomerTokens>>;

beforeAll(async () => {
  tokenFor = await fakeCustomerTokens();
});

const site = async (depositPercent = 0) => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client, 3);
  const plan = await depositPlan(client, place, depositPercent);
  const key = await websiteKey(client, place.property.id);

  return { org, client, place, plan, key };
};

const Shown = z.object({ paid: z.number(), status: z.string() });

describe('the website API at its edges', () => {
  it('counts a visitor the server names on their own, so one cannot use up the hotel’s holds', async () => {
    const { key, place } = await site();

    const holdAs = async (visitor: string, tag: string) => {
      const response = await fetch(`${address()}/portal/v1/holds`, {
        method: 'POST',
        headers: {
          'x-portal-token': key,
          'x-visitor-ip': visitor,
          'content-type': 'application/json',
        },
        body: JSON.stringify(holdFor(place, tag, 40, 41)),
      });

      await response.arrayBuffer();

      return response.status;
    };

    const greedy: number[] = [];

    for (let attempt = 0; attempt < 11; attempt += 1) {
      greedy.push(await holdAs('203.0.113.7', `greedy-${attempt}`));
    }

    expect(greedy.filter((status) => status === 429)).toHaveLength(1);
    expect(greedy[10]).toBe(429);
    expect(await holdAs('203.0.113.8', 'other')).not.toBe(429);
  });

  it('refuses a body larger than any call needs before reading it', async () => {
    const { key } = await site();

    const response = await fetch(`${address()}/portal/v1/reservations/lookup`, {
      method: 'POST',
      headers: { 'x-portal-token': key, 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'A'.repeat(200_000), email: guest.email }),
    });

    expect(response.status).toBe(413);
  });

  it('keeps the desk’s holds out of a website’s reach', async () => {
    const { key, client, place } = await site();
    const { ratePlanId, ...room } = stayOf(place, 30, 31);
    const deskHold = await client.inventoryHold.create(room);

    expect(ratePlanId).toBeTruthy();
    expect(await call(`/holds/${deskHold.id}`, key)).toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND', data: { record: 'hold' } },
    });
    expect((await call(`/holds/${deskHold.id}/release`, key, {})).status).toBe(404);
    expect((await client.inventoryHold.get({ id: deskHold.id })).live).toBe(true);
  });

  it('answers a hold retry only for the original room type and both original dates', async () => {
    const { key, place, client } = await site();
    const request = holdFor(place, 'cart-hold-1', 10, 12);
    const first = await call('/holds', key, request);
    const same = await call('/holds', key, request);

    expect(Hold.parse(same.body).id).toBe(Hold.parse(first.body).id);

    const suite = await client.roomType.create({
      propertyId: request.propertyId,
      code: 'SUITE',
      name: 'Suite',
    });

    const overlaps = holdFor(place, request.idempotencyKey, 11, 13);

    for (const changed of [
      { roomTypeId: suite.id },
      { checkIn: overlaps.checkIn },
      { checkOut: overlaps.checkOut },
    ]) {
      expect(await call('/holds', key, { ...request, ...changed })).toMatchObject({
        status: 409,
        body: { code: 'TAKEN', data: { field: 'idempotencyKey' } },
      });
    }
  });

  it('makes no customer in erxes for a booking that cannot be made', async () => {
    const { org, key, place } = await site();
    const hold = Hold.parse((await call('/holds', key, holdFor(place, 'hold-first'))).body);

    const refused = await call('/reservations', key, {
      holdId: hold.id,
      ratePlanId: 'no-such-plan',
      guest,
      idempotencyKey: 'reserve-first',
    });

    expect(refused.status).toBe(404);
    expect(coreCustomers(org)).toEqual([]);
  });

  it('shows what the hotel still holds after a refund, and asks for the deposit again', async () => {
    const { org, key, client, place, plan } = await site(30);
    const booked = Booked.parse((await book(key, place, plan.id, 'refund')).body);
    const lookup = { code: booked.code, email: guest.email };
    const { items } = await client.reservation.list({ propertyId: place.property.id });
    const { folio } = await client.reservation.get({ id: items[0]?.id ?? '' });

    const due = z.object({ amount: z.number() });
    const deposit = due.parse((await call('/reservations/pay', key, lookup)).body).amount;
    const [invoice] = payableInvoices(org);

    payInvoice(org, invoice?.id ?? '');

    const { payments } = await client.folio.get({ id: folio.id });
    const paymentId = payments[0]?.id ?? '';

    await client.payment.refresh({ paymentId });
    expect(Shown.parse((await call('/reservations/lookup', key, lookup)).body).paid).toBe(deposit);

    await client.payment.refund({ paymentId, reason: 'Paid by mistake' });

    // Nothing is held any more, so the deposit is due again instead of `NOTHING_DUE`.
    expect(Shown.parse((await call('/reservations/lookup', key, lookup)).body).paid).toBe(0);
    expect(due.parse((await call('/reservations/pay', key, lookup)).body).amount).toBe(deposit);
    expect(deposit).toBe(0.3 * 2 * NIGHT);
  });

  it('reads but changes nothing once the plugin left the hotel’s plan', async () => {
    const { org, key, place } = await site();

    setPlanAccess(org, 'read_only');

    expect((await call('/properties', key)).status).toBe(200);
    expect(await call('/holds', key, holdFor(place, 'hold-first'))).toMatchObject({
      status: 402,
      body: { code: 'READ_ONLY' },
    });
  });

  it('gives a guest a working code again after the plugin’s secret changed', async () => {
    const { key, place, plan } = await site();
    const first = Booked.parse((await book(key, place, plan.id, 'rotate')).body);
    const before = config.pluginSecret;

    config.pluginSecret = `${before}-rotated`;

    try {
      const again = Booked.parse((await book(key, place, plan.id, 'rotate')).body);

      expect(again.number).toBe(first.number);
      expect(again.code).not.toBe(first.code);
      expect(
        (await call('/reservations/lookup', key, { code: again.code, email: guest.email })).status,
      ).toBe(200);
    } finally {
      config.pluginSecret = before;
    }
  });
});

describe('a signed-in guest at the edges', () => {
  it('takes only a token for the hotel’s own website', async () => {
    const { org, key } = await site();
    const customer = addCustomer(org, { firstName: 'Saraa', primaryEmail: guest.email });
    const ours = await tokenFor(org, customer.id);
    const another = await tokenFor(org, customer.id, '15m', 'a-store-website');

    expect((await send('/portal/v1/me', { key, token: ours })).status).toBe(200);
    expect((await send('/portal/v1/me', { key, token: another })).status).toBe(401);
    expect((await send('/portal/v1/properties', { key, token: ours })).status).toBe(200);
    expect((await send('/portal/v1/properties', { key, token: another })).status).toBe(401);
  });

  it('pages a guest’s bookings, and hides them from the same guest on another property’s site', async () => {
    const { org, client, key, place, plan } = await site();
    const customer = addCustomer(org, { firstName: 'Saraa', primaryEmail: guest.email });
    const token = await tokenFor(org, customer.id);
    const numbers: string[] = [];

    for (const [index, from] of [10, 14, 18].entries()) {
      const hold = Hold.parse(
        (await call('/holds', key, holdFor(place, `hold-stay-${index}`, from, from + 1))).body,
      );

      const made = await send('/portal/v1/reservations', {
        key,
        token,
        body: { holdId: hold.id, ratePlanId: plan.id, guest, idempotencyKey: `book-stay-${index}` },
      });

      numbers.push(Booked.parse(made.body).number);
    }

    const Mine = z.array(z.object({ number: z.string() }));

    const page = async (query: string) =>
      Mine.parse((await send(`/portal/v1/me/reservations${query}`, { key, token })).body).map(
        ({ number }) => number,
      );

    expect(await page('')).toEqual(numbers.toReversed());
    expect(await page('?limit=2')).toEqual(numbers.toReversed().slice(0, 2));
    expect(await page('?limit=2&offset=2')).toEqual([numbers[0]]);

    const elsewhere = await hotel(client);

    const elsewhereKey = await websiteKey(client, elsewhere.property.id);

    const { portalId } = await client.website.get({ propertyId: elsewhere.property.id });

    if (!portalId) throw new Error('The second site must be a portal in core');

    const otherToken = await tokenFor(org, customer.id, '15m', portalId);

    const cancelled = await send(`/portal/v1/me/reservations/${numbers[0]}/cancel`, {
      key: elsewhereKey,
      token: otherToken,
      body: {},
    });

    expect(cancelled).toMatchObject({ status: 404, body: { code: 'NOT_FOUND' } });
    expect(
      (await send('/portal/v1/me/reservations', { key: elsewhereKey, token: otherToken })).body,
    ).toEqual([]);
    expect((await send('/portal/v1/properties', { key, token: otherToken })).status).toBe(401);
    expect(await page('')).toHaveLength(3);
  });
});
