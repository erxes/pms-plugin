import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { clientAs, daysFromNow, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

describe('changing a reservation', () => {
  it('will not move it to a room type that is no longer sold', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create({ ...stayOf(place, 3, 4) });

    const retired = await client.roomType.create({
      propertyId: place.property.id,
      code: 'OLD',
      name: 'Old wing',
    });

    await client.rate.create({ ratePlanId: place.plan.id, roomTypeId: retired.id, amount: NIGHT });
    await client.roomType.update({ id: retired.id, status: 'inactive' });

    await expect(
      client.reservation.modify({ id: reservation.id, roomTypeId: retired.id }),
    ).rejects.toMatchObject({ code: 'WRONG_STATUS', data: { status: 'inactive' } });
  });

  it('moves the dates and the room in one change, and refuses a room taken on the new nights', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const [first, second] = place.rooms;

    const moving = await client.reservation.create({
      ...stayOf(place, 3, 5),
      roomId: first?.id,
      confirm: true,
    });

    await client.reservation.create({ ...stayOf(place, 7, 8), roomId: second?.id, confirm: true });

    await expect(
      client.reservation.modify({
        id: moving.id,
        checkIn: daysFromNow(4),
        checkOut: daysFromNow(6),
        roomId: second?.id,
      }),
    ).resolves.toMatchObject({
      checkIn: daysFromNow(4),
      checkOut: daysFromNow(6),
      roomId: second?.id,
      totalAmount: moving.totalAmount,
    });

    await expect(
      client.reservation.modify({
        id: moving.id,
        checkIn: daysFromNow(6),
        checkOut: daysFromNow(8),
      }),
    ).rejects.toMatchObject({ code: 'ROOM_TAKEN' });
  });

  it("takes the new rate plan's cancellation terms with its price", async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create({ ...stayOf(place, 3, 4), confirm: true });

    const strict = await client.ratePlan.create({
      propertyId: place.property.id,
      code: 'NRF',
      name: 'Non-refundable',
      cancellationPolicy: [{ withinDays: 365, penaltyPercent: 100 }],
    });

    await client.rate.create({
      ratePlanId: strict.id,
      roomTypeId: place.roomType.id,
      amount: NIGHT,
    });
    await client.ratePlan.setStatus({ id: strict.id, status: 'active' });
    await client.reservation.modify({ id: reservation.id, ratePlanId: strict.id });
    await client.reservation.cancel({ id: reservation.id, reason: 'Plans changed' });

    const { folio } = await client.reservation.get({ id: reservation.id });

    expect(folio.totals.charges).toBe(NIGHT);
  });

  it('charges the no-show fee when a missed arrival is cancelled instead', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create({ ...stayOf(place, 0, 2), confirm: true });

    await client.settings.update({ propertyId: place.property.id, noShowCharge: 'full' });
    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_reservations set check_in = ${daysFromNow(-1)}, check_out = ${daysFromNow(1)} where id = ${reservation.id}`,
      ),
    );

    const noOverride = clientAs(
      org,
      Object.values(PERMISSIONS).filter((action) => action !== PERMISSIONS.priceOverride),
    );

    await expect(
      noOverride.reservation.cancel({ id: reservation.id, reason: 'Never came', waiveFee: true }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await noOverride.reservation.cancel({ id: reservation.id, reason: 'Never came' });

    const { folio } = await client.reservation.get({ id: reservation.id });

    expect(folio.totals.charges).toBe(2 * NIGHT);
  });

  it('will not confirm a reservation whose stay is over', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create({ ...stayOf(place, 0, 1) });

    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_reservations set check_in = ${daysFromNow(-2)}, check_out = ${daysFromNow(-1)}, held_until = null where id = ${reservation.id}`,
      ),
    );

    await expect(client.reservation.confirm({ id: reservation.id })).rejects.toMatchObject({
      code: 'TOO_LATE',
    });
  });
});
