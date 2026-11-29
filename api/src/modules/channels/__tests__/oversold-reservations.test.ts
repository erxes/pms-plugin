import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import {
  type Client,
  clientAs,
  daysFromNow,
  guest,
  hotel,
  type Hotel,
  letHoldsRunOut,
  newOrg,
  stayOf,
} from '#/test/helpers.ts';

/** Takes `roomId` off sale behind the API's back, as a sale the lock missed would. */
const unsell = (orgId: string, roomId: string) =>
  withOrg(orgId, (tx) =>
    tx.execute(sql`update pms_rooms set sellable = false where id = ${roomId}`),
  );

const book = async (client: Client, place: Hotel, from: number, to: number, roomTypeId?: string) =>
  (
    await client.reservation.create({
      ...stayOf(place, from, to),
      ...(roomTypeId && { roomTypeId }),
      confirm: true,
    })
  ).id;

describe('the reservations of an oversold night', () => {
  it('are those holding a room of the short type on a short night', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);

    const deluxe = await client.roomType.create({
      propertyId: place.property.id,
      code: 'DLX',
      name: 'Deluxe',
    });

    await client.room.create({
      propertyId: place.property.id,
      roomTypeId: deluxe.id,
      number: '201',
    });
    await client.rate.create({ ratePlanId: place.plan.id, roomTypeId: deluxe.id, amount: 200_000 });

    await client.reservation.create(stayOf(place, 10, 11));
    await letHoldsRunOut(org);

    const cancelled = await book(client, place, 10, 11);

    await client.reservation.cancel({ id: cancelled, reason: 'Changed plans' });

    const confirmed = await book(client, place, 10, 11);
    const held = await client.reservation.create(stayOf(place, 10, 11));
    const arriving = [await book(client, place, 14, 15), await book(client, place, 14, 15)];

    await book(client, place, 12, 13);
    await book(client, place, 13, 14);
    await book(client, place, 10, 11, deluxe.id);
    await unsell(org, place.rooms[1]?.id ?? '');

    const oversold = await client.inventory.oversold({ propertyId: place.property.id });

    expect(oversold.nights).toEqual([
      { roomTypeId: place.roomType.id, night: daysFromNow(10), short: 1 },
      { roomTypeId: place.roomType.id, night: daysFromNow(14), short: 1 },
    ]);
    expect(oversold.reservations.map(({ id }) => id).toSorted()).toEqual(
      [confirmed, held.id, ...arriving].toSorted(),
    );
    expect(oversold.reservations.map(({ checkIn }) => checkIn)).toEqual([
      daysFromNow(10),
      daysFromNow(10),
      daysFromNow(14),
      daysFromNow(14),
    ]);
  });

  it('take in a guest still in the room past check-out', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);

    const staying = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: staying.id });
    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_reservations set check_in = ${daysFromNow(-3)}, check_out = ${daysFromNow(-1)} where id = ${staying.id}`,
      ),
    );

    const tonight = await book(client, place, 0, 1);

    await book(client, place, 1, 2);
    await unsell(org, place.rooms[1]?.id ?? '');

    await expect(
      client.inventory.oversold({ propertyId: place.property.id }),
    ).resolves.toMatchObject({
      nights: [{ roomTypeId: place.roomType.id, night: daysFromNow(0), short: 1 }],
      reservations: [{ id: staying.id }, { id: tonight }],
    });
  });
});
