import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('occupancy, ADR and RevPAR', () => {
  it('shows the room nights each figure divides by, on either occupancy base', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';
    const { items } = await client.rate.list({ ratePlanId: place.plan.id });

    await client.rate.update({
      id: items[0]?.id ?? '',
      roomTypeId: place.roomType.id,
      amount: 300_000,
    });
    await client.reservation.create({
      ...stayOf(place, 0, 9),
      roomId,
      guests: [guest],
      confirm: true,
    });
    await client.room.block({
      roomId,
      reason: 'Boiler',
      fromDate: daysFromNow(10),
      toDate: daysFromNow(13),
    });

    const month = () =>
      client.report.summary({
        propertyId: place.property.id,
        from: daysFromNow(0),
        to: daysFromNow(29),
      });

    expect((await month()).total).toEqual({
      rooms: 30,
      outOfOrder: 3,
      available: 27,
      sold: 9,
      overstays: 0,
      roomRevenue: 2_700_000,
      occupancy: 33.3,
      adr: 300_000,
      revPar: 100_000,
    });

    await client.settings.update({ propertyId: place.property.id, occupancyBase: 'all' });

    expect((await month()).total).toMatchObject({
      available: 30,
      occupancy: 30,
      adr: 300_000,
      revPar: 90_000,
    });
  });

  it('gives no figure, not 0, when there was nothing to divide by', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    await client.room.block({ roomId: place.rooms[0]?.id ?? '', reason: 'Boiler' });

    const today = { propertyId: place.property.id, from: daysFromNow(0), to: daysFromNow(0) };
    const summary = await client.report.summary(today);

    expect(summary.total).toEqual({
      rooms: 1,
      outOfOrder: 1,
      available: 0,
      sold: 0,
      overstays: 0,
      roomRevenue: 0,
      occupancy: null,
      adr: null,
      revPar: null,
    });
    expect(summary.days).toMatchObject([{ occupancy: null, adr: null, revPar: null }]);

    const overview = await client.report.overview({ propertyId: place.property.id });

    expect(overview.day).toMatchObject({ available: 0, occupancy: null });
    expect(overview.rates).toEqual({ roomRevenue: 0, adr: null, revPar: null });

    await client.settings.update({ propertyId: place.property.id, occupancyBase: 'all' });

    expect((await client.report.summary(today)).total).toMatchObject({
      available: 1,
      occupancy: 0,
      adr: null,
      revPar: 0,
    });
  });
});
