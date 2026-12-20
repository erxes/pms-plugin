import { describe, expect, it } from 'vite-plus/test';
import { manifest } from '#/core.ts';
import { Booked, booker, depositPlan, guest, Hold, holdFor } from '#/test/booking.ts';
import { giveNoInstructions, payableInvoices, refuseInvoices } from '#/test/fake-payments.ts';
import { clientAs, guest as deskGuest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';
import { servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

const address = servedApp();
const call = websiteCaller(address);
const book = booker(call);

describe('what a website is told, and who may do what', () => {
  it('keeps what erxes refused to itself and tells the guest to contact the hotel', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const plan = await depositPlan(client, place, 30);
    const key = await websiteKey(client, place.property.id);
    const booked = Booked.parse((await book(key, place, plan.id, 'gateway')).body);

    refuseInvoices(org, 'Merchant 4471 is suspended by the bank');

    const refused = await call('/reservations/pay', key, {
      code: booked.code,
      email: guest.email,
    });

    expect(refused).toMatchObject({ status: 409, body: { code: 'CONTACT_HOTEL' } });
    expect(JSON.stringify(refused.body)).not.toContain('4471');
  });

  it('tells the guest the hotel takes no online payment when its gateway gives nothing to pay by', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const plan = await depositPlan(client, place, 30);
    const key = await websiteKey(client, place.property.id);
    const booked = Booked.parse((await book(key, place, plan.id, 'transfer-only')).body);
    const lookup = { code: booked.code, email: guest.email };

    giveNoInstructions(org, true);

    const refused = await call('/reservations/pay', key, lookup);

    expect(refused).toMatchObject({ status: 409, body: { code: 'NO_ONLINE_PAYMENT' } });
    expect(payableInvoices(org)).toEqual([]);

    const [folio] = (await client.folio.list({ propertyId: place.property.id })).items;

    expect((await client.folio.get({ id: folio?.id ?? '' })).payments).toMatchObject([
      { method: 'invoice', status: 'cancelled' },
    ]);

    giveNoInstructions(org, false);

    const paid = await call('/reservations/pay', key, lookup);

    expect(paid.status).toBe(200);
    expect(paid.body).toHaveProperty('qrText', expect.stringContaining('TEST:'));
  });

  it('confirms at once a booking whose deposit comes to nothing', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const key = await websiteKey(client, place.property.id);

    const free = await client.ratePlan.create({
      propertyId: place.property.id,
      code: 'FREE',
      name: 'Complimentary',
      depositPercent: 30,
    });

    await client.rate.create({ ratePlanId: free.id, roomTypeId: place.roomType.id, amount: 0 });
    await client.ratePlan.setStatus({ id: free.id, status: 'active' });

    const hold = Hold.parse((await call('/holds', key, holdFor(place, 'hold-free-1'))).body);

    const booked = await call('/reservations', key, {
      holdId: hold.id,
      ratePlanId: free.id,
      guest,
      idempotencyKey: 'reserve-free-1',
    });

    expect(booked).toMatchObject({
      status: 200,
      body: { status: 'confirmed', totalAmount: 0, depositAmount: 0 },
    });
  });

  it('lets a revenue manager book at a discount, as the price override is theirs', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org), 2);

    const permissions =
      manifest.permissionSets.find((set) => set.key === 'revenue_manager')?.permissions ?? [];

    const reservation = await clientAs(org, permissions).reservation.create({
      ...stayOf(place, 3, 5),
      guests: [deskGuest],
      discount: NIGHT / 2,
    });

    expect(reservation.totalAmount).toBe(2 * NIGHT - NIGHT / 2);
  });
});
