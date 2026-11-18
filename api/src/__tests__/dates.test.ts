import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

const refused = (code: string, data?: Record<string, unknown>) => ({
  defined: true,
  code,
  status: 400,
  ...(data && { data }),
});

describe('dates a member types', () => {
  it('refuses a day the calendar does not have, wherever a day is asked', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const propertyId = place.property.id;

    const bad = { code: 'BAD_REQUEST', status: 400 };

    await expect(
      client.reservation.create({ ...stayOf(place, 1, 2), checkOut: '2027-02-29' }),
    ).rejects.toMatchObject(bad);
    await expect(
      client.availability.search({ propertyId, checkIn: '2026-13-01', checkOut: '2027-01-02' }),
    ).rejects.toMatchObject(bad);
    await expect(
      client.calendar.grid({ propertyId, from: '2026-04-31', to: '2026-05-10' }),
    ).rejects.toMatchObject(bad);
    await expect(
      client.report.summary({ propertyId, from: '2026-11-00', to: '2026-11-10' }),
    ).rejects.toMatchObject(bad);
    await expect(
      client.room.block({
        roomId: place.rooms[0]?.id ?? '',
        kind: 'out_of_service',
        reason: 'Painting',
        fromDate: '2026-06-31',
      }),
    ).rejects.toMatchObject(bad);
  });

  it('refuses a stay that ends the day it starts, starts before today or runs too long', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    await expect(client.reservation.create(stayOf(place, 2, 2))).rejects.toMatchObject(
      refused('CHECK_OUT_BEFORE_CHECK_IN'),
    );
    await expect(client.reservation.create(stayOf(place, -1, 1))).rejects.toMatchObject(
      refused('CHECK_IN_PAST', { today: daysFromNow(0) }),
    );
    await expect(client.reservation.create(stayOf(place, 1, 400))).rejects.toMatchObject({
      defined: true,
      status: 400,
    });
  });

  it('prices each night of a stay across the new year', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const year = Number(daysFromNow(0).slice(0, 4)) + 1;

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      checkIn: `${year}-12-30`,
      checkOut: `${year + 1}-01-02`,
      guests: [guest],
      confirm: true,
    });

    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      checkOut: `${year + 1}-01-02`,
      totalAmount: 3 * NIGHT,
    });
  });
});
