import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

describe('a guest who stays past check-out', () => {
  it('keeps the room off sale tonight, and pays the extra nights once the desk extends', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    const stay = await client.stay.checkIn({ reservationId: reservation.id });

    // The stay was two nights ago to yesterday, and the guest is still in the room.
    await withOrg(org, async (tx) => {
      await tx.execute(
        sql`update pms_reservations set check_in = ${daysFromNow(-2)}, check_out = ${daysFromNow(-1)},
          price = jsonb_set(price, '{nights,0,date}', to_jsonb(${daysFromNow(-2)}::text))
          where id = ${reservation.id}`,
      );
      await tx.execute(
        sql`update pms_folio_items set service_date = ${daysFromNow(-2)},
          source_id = ${`${reservation.id}:${daysFromNow(-2)}`}
          where source_id = ${`${reservation.id}:${daysFromNow(0)}`}`,
      );
    });

    const tonight = await client.availability.search(stayOf(place, 0, 1));

    expect(tonight.items[0]?.available).toBe(1);
    await expect(
      client.reservation.create({ ...stayOf(place, 0, 1), roomId: place.rooms[0]?.id }),
    ).rejects.toMatchObject({ code: 'ROOM_TAKEN' });

    // Tomorrow is open again: nobody knows yet that the guest stays on.
    const tomorrow = await client.availability.search(stayOf(place, 1, 2));

    expect(tomorrow.items[0]?.available).toBe(2);

    await client.stay.extend({ id: stay.id, checkOut: daysFromNow(1) });

    const after = await client.reservation.get({ id: reservation.id });

    expect(after.checkOut).toBe(daysFromNow(1));
    expect(after.folio.totals.charges).toBe(3 * NIGHT);
  });

  it('frees the room the day a guest is due out, before they have left', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });
    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_reservations set check_in = ${daysFromNow(-1)}, check_out = ${daysFromNow(0)} where id = ${reservation.id}`,
      ),
    );

    const tonight = await client.availability.search(stayOf(place, 0, 1));

    expect(tonight.items[0]?.available).toBe(1);
  });
});
