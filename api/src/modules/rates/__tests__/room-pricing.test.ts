import { describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { clientAs, daysFromNow, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';
import { booker, depositPlan } from '#/test/booking.ts';
import { fakeCore } from '#/test/fake-core.ts';
import { servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

const portal = websiteCaller(servedApp());

describe('automatic room pricing', () => {
  it('shows and books the same product price on the portal and calculates its deposit and tax', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const plan = await depositPlan(client, place, 25);
    const key = await websiteKey(client, place.property.id);
    const stay = stayOf(place, 10, 12);
    const price = { roomTotal: 160_000, total: 176_000, tax: 16_000 };

    await client.settings.update({
      propertyId: place.property.id,
      taxPercent: 10,
      taxIncluded: false,
    });

    const rule = await client.pricingRule.create({
      propertyId: place.property.id,
      kind: 'room',
      name: 'Standard room offer',
      settings: {
        method: 'fixed',
        value: 80_000,
        productIds: [place.roomType.productId ?? ''],
        startDate: daysFromNow(0),
        endDate: daysFromNow(0),
      },
    });

    await expect(client.accommodation.quote(stay)).resolves.toMatchObject({
      price: { roomTotal: 2 * NIGHT },
    });
    await client.pricingRule.update({ id: rule.id, status: 'active' });
    await expect(client.accommodation.quote(stay)).resolves.toMatchObject({ price });
    await expect(client.availability.search(stay)).resolves.toMatchObject({
      items: [{ offers: [{ price }, { price }] }],
    });

    const query = new URLSearchParams({
      propertyId: stay.propertyId,
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
    });

    expect((await portal(`/availability?${query.toString()}`, key)).body).toMatchObject({
      items: [{ offers: [{ price }, { price }] }],
    });
    expect((await portal(`/properties/${stay.propertyId}`, key)).body).toMatchObject({
      roomTypes: [{ fromPrice: 80_000 }],
    });
    const answer = await booker(portal)(key, place, plan.id, 'room-offer');
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      totalAmount: 176_000,
      depositAmount: 44_000,
      status: 'pending',
    });
    expect(answer.body.nights).toEqual([
      { date: stay.checkIn, price: 80_000 },
      { date: daysFromNow(11), price: 80_000 },
    ]);
  });

  it('uses the original stay subtotal to qualify added nights and posts only agreed prices to the folio', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const stay = stayOf(place, 0, 2);

    const original = await client.pricingRule.create({
      propertyId: place.property.id,
      kind: 'room',
      name: 'Two-night offer',
      settings: { method: 'percent', value: 20, quantity: 2 },
    });

    await client.pricingRule.update({ id: original.id, status: 'active' });

    const booked = await client.reservation.create({
      ...stay,
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
      discount: 5_000,
    });

    expect(booked.totalAmount).toBe(155_000);
    await client.pricingRule.update({ id: original.id, status: 'archived' });

    const replacement = await client.pricingRule.create({
      propertyId: place.property.id,
      kind: 'room',
      name: 'Three-night offer',
      settings: { method: 'amount', value: 30_000, quantity: 3, minSubtotal: 300_000 },
    });

    await client.pricingRule.update({ id: replacement.id, status: 'active' });
    const key = await websiteKey(client, place.property.id);
    expect((await portal(`/properties/${stay.propertyId}`, key)).body).toMatchObject({
      roomTypes: [{ fromPrice: NIGHT }],
    });
    const changed = await client.reservation.modify({ id: booked.id, checkOut: daysFromNow(3) });

    expect(changed.price.nights.map((night) => night.price)).toEqual([80_000, 80_000, 70_000]);
    expect(changed.totalAmount).toBe(225_000);
    await client.pricingRule.update({ id: replacement.id, status: 'archived' });
    const inHouse = await client.stay.checkIn({ reservationId: booked.id, idVerified: true });

    await client.stay.extend({ id: inHouse.id, checkOut: daysFromNow(4) });
    const detail = await client.reservation.get({ id: booked.id });
    expect(detail.totalAmount).toBe(325_000);
    expect(detail.folio.totals.charges).toBe(detail.totalAmount);
    expect(detail.price.nights.map((night) => night.price)).toEqual([
      80_000,
      80_000,
      70_000,
      NIGHT,
    ]);
  });

  it('keeps an agreed night after its tariff is withdrawn and prices only the new night', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const dates = stayOf(place, 10, 11);
    const [rate] = (await client.rate.list({ ratePlanId: dates.ratePlanId })).items;
    const reservation = await client.reservation.create({ ...dates, confirm: true });
    const [night] = reservation.price.nights;
    expect(night).toEqual({
      date: dates.checkIn,
      rateId: rate?.id,
      price: NIGHT,
      tax: 0,
    });

    await client.rate.remove({ id: rate?.id ?? '' });

    const added = await client.rate.create({
      roomTypeId: dates.roomTypeId,
      ratePlanId: dates.ratePlanId,
      dateFrom: dates.checkOut,
      amount: 65_000,
    });

    const checkOut = daysFromNow(12);
    await expect(client.accommodation.quote({ ...dates, checkOut })).rejects.toMatchObject({
      code: 'NO_RATE',
      data: { date: dates.checkIn },
    });
    const extended = await client.reservation.modify({ id: reservation.id, checkOut });
    expect(extended.price.nights).toEqual([
      night,
      { date: dates.checkOut, rateId: added.id, price: 65_000, tax: 0 },
    ]);
    expect(extended.totalAmount).toBe(NIGHT + 65_000);
  });

  it('confirms a free booking and asks for its deposit if the offer ends while resolving the guest', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const plan = await depositPlan(client, place, 50);
    const key = await websiteKey(client, place.property.id);

    const rule = await client.pricingRule.create({
      propertyId: place.property.id,
      kind: 'room',
      name: 'Complimentary stay',
      settings: { method: 'fixed', value: 0 },
    });

    await client.pricingRule.update({ id: rule.id, status: 'active' });
    const answer = await booker(portal)(key, place, plan.id, 'free-room');
    expect(answer.body).toMatchObject({ status: 'confirmed', depositAmount: 0, totalAmount: 0 });

    const core = fakeCore.forOrg(org);
    const scoped = vi.spyOn(fakeCore, 'forOrg').mockReturnValue(core);
    onTestFinished(() => scoped.mockRestore());
    const findOrCreate = core.customers.findOrCreate;
    vi.spyOn(core.customers, 'findOrCreate').mockImplementationOnce(async (input) => {
      await client.pricingRule.update({ id: rule.id, status: 'archived' });

      return findOrCreate(input);
    });

    const expired = await booker(portal)(key, place, plan.id, 'expired-offer');
    expect(expired.status).toBe(200);
    expect(expired.body).toMatchObject({
      status: 'pending',
      depositAmount: NIGHT,
      totalAmount: 2 * NIGHT,
    });
  });
});
