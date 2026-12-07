import { sql } from 'drizzle-orm';
import { expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { holds } from '#/db/schema/reservations.ts';
import { clientAs, daysFromNow, hotel, letHoldsRunOut, newOrg, stayOf } from '#/test/helpers.ts';

it('shows an inactive type with a room, then only on its old booking dates after the room is archived', async () => {
  const client = clientAs(newOrg());
  const place = await hotel(client, 1);
  const propertyId = place.property.id;
  const id = place.roomType.id;
  const room = place.rooms[0];

  if (!room) throw new Error('Expected a room');

  const empty = await client.roomType.create({ propertyId, code: 'NEW', name: 'New' });
  const dates = stayOf(place, -7, -5);
  await client.reservation.import({
    ...dates,
    externalReference: 'old-calendar-booking',
    roomId: room.id,
    status: 'pending',
    createdAt: new Date(daysFromNow(-10)),
    totalAmount: 0,
  });

  await client.roomType.update({ id, status: 'inactive' });
  const after = { propertyId, from: dates.checkOut, to: daysFromNow(1) };

  const types = async (from: string, to: string) =>
    (await client.calendar.grid({ propertyId, from, to })).roomTypes.map((type) => type.id);

  expect(await types(after.from, after.to)).toContain(id);
  await expect(client.room.remove({ id: room.id })).resolves.toMatchObject({ deleted: false });
  expect(await types(after.from, after.to)).toEqual([empty.id]);
  expect(await types(daysFromNow(-9), dates.checkIn)).toEqual([empty.id]);

  const history = await client.calendar.grid({
    propertyId,
    from: dates.checkIn,
    to: dates.checkOut,
  });

  expect(history.roomTypes.map((type) => type.id)).toContain(id);
  expect(history.reservations).toMatchObject([{ roomTypeId: id, roomId: room.id }]);
});

it('keeps a roomless inactive type only on nights with a live hold', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client, 0);
  const id = place.roomType.id;
  const propertyId = place.property.id;
  const checkIn = daysFromNow(1);
  const checkOut = daysFromNow(3);
  await client.roomType.update({ id, status: 'inactive' });

  // An outstanding hold from before the inventory was retired.
  await withOrg(org, (tx) =>
    tx.insert(holds).values({
      orgId: org,
      propertyId,
      roomTypeId: id,
      checkIn,
      checkOut,
      expiresAt: sql`now() + interval '1 hour'`,
      createdBy: 'front-desk',
    }),
  );

  const range = { propertyId, from: checkIn, to: checkOut };
  await expect(client.calendar.grid(range)).resolves.toMatchObject({
    roomTypes: [{ id }],
    holds: [{ roomTypeId: id }],
  });
  await expect(
    client.calendar.grid({ propertyId, from: checkOut, to: daysFromNow(4) }),
  ).resolves.toMatchObject({ roomTypes: [], holds: [] });
  await letHoldsRunOut(org);
  await expect(client.calendar.grid(range)).resolves.toMatchObject({ roomTypes: [], holds: [] });
});
