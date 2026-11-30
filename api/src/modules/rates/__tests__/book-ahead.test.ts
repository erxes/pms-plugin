import { describe, expect, it } from 'vite-plus/test';
import { clientAs, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';
import { servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

const portal = websiteCaller(servedApp());

const earlyBird = async (client: ReturnType<typeof clientAs>, propertyId: string) => {
  const rule = await client.pricingRule.create({
    propertyId,
    kind: 'room',
    name: 'Early booking',
    settings: { method: 'percent', value: 10, minDaysAhead: 60 },
  });

  await client.pricingRule.update({ id: rule.id, status: 'active' });

  return rule;
};

describe('book-ahead room pricing', () => {
  it('discounts a stay booked far enough ahead and shows the site the price before it', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const key = await websiteKey(client, place.property.id);

    await earlyBird(client, place.property.id);

    const early = stayOf(place, 60, 62);
    const late = stayOf(place, 59, 61);
    const discounted = { price: 0.9 * NIGHT, basePrice: NIGHT };

    await expect(client.accommodation.quote(early)).resolves.toMatchObject({
      price: { roomTotal: 1.8 * NIGHT, nights: [discounted, discounted] },
    });
    await expect(client.accommodation.quote(late)).resolves.toMatchObject({
      price: { roomTotal: 2 * NIGHT },
    });

    const query = new URLSearchParams({
      propertyId: early.propertyId,
      checkIn: early.checkIn,
      checkOut: early.checkOut,
    });

    expect((await portal(`/availability?${query.toString()}`, key)).body).toMatchObject({
      items: [{ offers: [{ price: { nights: [discounted, discounted] } }] }],
    });

    const booked = await client.reservation.create({
      ...early,
      roomId: place.rooms[0]?.id,
      guests: [guest],
    });

    expect(booked.totalAmount).toBe(1.8 * NIGHT);
  });

  it('counts the days ahead from the booking day in a preview', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const rule = await earlyBird(client, place.property.id);

    const sample = {
      id: rule.id,
      unitPrice: NIGHT,
      quantity: 1,
      subtotal: NIGHT,
      createdAt: '2027-01-01T12:00:00+08:00',
      checkoutAt: '2027-01-01T12:00:00+08:00',
    };

    await expect(client.pricingRule.preview({ ...sample, arrival: '2027-03-02' })).resolves.toEqual(
      {
        eligible: true,
        unitPrice: 0.9 * NIGHT,
      },
    );
    await expect(client.pricingRule.preview({ ...sample, arrival: '2027-03-01' })).resolves.toEqual(
      {
        eligible: false,
        unitPrice: NIGHT,
      },
    );
    await expect(client.pricingRule.preview(sample)).resolves.toEqual({
      eligible: false,
      unitPrice: NIGHT,
    });
  });

  it('refuses booking ahead on restaurant and service rules', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    for (const kind of ['restaurant', 'service'] as const) {
      await expect(
        client.pricingRule.create({
          propertyId: place.property.id,
          kind,
          name: 'Early lunch',
          settings: { method: 'percent', value: 10, minDaysAhead: 30 },
        }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
  });
});
