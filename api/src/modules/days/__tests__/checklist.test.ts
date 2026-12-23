import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { dayCloses } from '#/db/schema/dayCloses.ts';
import { inOrder } from '#/lib/sequence.ts';
import {
  type Client,
  clientAs,
  daysFromNow,
  guest,
  hotel,
  NIGHT,
  newOrg,
  stayOf,
} from '#/test/helpers.ts';
import { moveStay, unpostedNight } from './fixtures.ts';

const yesterday = daysFromNow(-1);

/** A hotel of `rooms` rooms whose day closes at midnight, so yesterday has always ended. */
const closingHotel = async (client: Client, rooms: number) => {
  const place = await hotel(client, rooms);

  await client.settings.update({ propertyId: place.property.id, dayClosesAt: '00:00' });

  return place;
};

describe('posting every missing night at once', () => {
  it('posts each night stayed with no charge, then nothing, and refuses a closed day', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await closingHotel(client, 3);
    const propertyId = place.property.id;

    await inOrder(place.rooms, async (room) => {
      const reservation = await client.reservation.create({
        ...stayOf(place, 0, 2),
        roomId: room.id,
        guests: [guest],
        confirm: true,
      });

      await client.stay.checkIn({ reservationId: reservation.id });
      await moveStay(org, reservation.id, -1);
    });

    const before = await client.day.audit({ propertyId, day: yesterday });

    expect(before.checks.find((check) => check.kind === 'missing_postings')?.count).toBe(3);
    await expect(client.day.postNights({ propertyId, day: yesterday })).resolves.toEqual({
      posted: 3,
      skipped: [],
    });
    await expect(client.day.nights({ propertyId, day: yesterday })).resolves.toMatchObject([
      { posted: NIGHT, status: 'posted' },
      { posted: NIGHT, status: 'posted' },
      { posted: NIGHT, status: 'posted' },
    ]);
    await expect(client.day.postNights({ propertyId, day: yesterday })).resolves.toEqual({
      posted: 0,
      skipped: [],
    });

    const { exceptions } = await client.day.audit({ propertyId, day: yesterday });

    await client.day.close({
      propertyId,
      day: yesterday,
      acknowledged: exceptions.map((exception) => exception.kind),
    });
    await expect(client.day.postNights({ propertyId, day: yesterday })).rejects.toMatchObject({
      code: 'DAY_CLOSED',
    });
  });
});

describe('posting nights when one stay has no rate', () => {
  it('posts the others and names the stay it skipped', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await closingHotel(client, 2);
    const propertyId = place.property.id;
    const stays: { id: string; number: string }[] = [];

    await inOrder(place.rooms, async (room) => {
      const reservation = await client.reservation.create({
        ...stayOf(place, 0, 2),
        roomId: room.id,
        guests: [guest],
        confirm: true,
      });

      await client.stay.checkIn({ reservationId: reservation.id });
      await moveStay(org, reservation.id, -1);
      stays.push(reservation);
    });

    const [unpriced, priced] = stays;

    if (!unpriced || !priced) throw new Error('Two stays expected');

    await withOrg(org, (tx) =>
      tx.execute(sql`
        update pms_reservations set price = jsonb_set(price, '{nights}', '[]'::jsonb)
        where id = ${unpriced.id}`),
    );

    await expect(client.day.postNights({ propertyId, day: yesterday })).resolves.toEqual({
      posted: 1,
      skipped: [{ reservationId: unpriced.id, number: unpriced.number }],
    });

    const nights = await client.day.nights({ propertyId, day: yesterday });

    expect(nights.filter((night) => night.status === 'posted')).toHaveLength(1);
  });
});

describe('marking every missed arrival a no-show', () => {
  it('marks all 60 guests due in, past the 50 a page lists, and leaves a later one', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await closingHotel(client, 3);
    const propertyId = place.property.id;
    const nights = Array.from({ length: 20 }, (_, night) => night + 1);

    // One at a time: each takes a room the last one left free. Moved back, all were due by yesterday.
    await inOrder(
      nights.flatMap((night) => place.rooms.map(() => night)),
      async (night) => {
        const reservation = await client.reservation.create({
          ...stayOf(place, night, night + 1),
          guests: [guest],
          confirm: true,
        });

        await moveStay(org, reservation.id, -22);
      },
    );

    const later = await client.reservation.create({
      ...stayOf(place, 1, 2),
      guests: [guest],
      confirm: true,
    });

    const before = await client.day.audit({ propertyId, day: yesterday });

    expect(before.checks.find((check) => check.kind === 'pending_arrivals')?.count).toBe(60);
    await expect(
      client.reservation.noShowArrivals({ propertyId, day: yesterday }),
    ).resolves.toEqual({ marked: 60 });

    const after = await client.day.audit({ propertyId, day: yesterday });

    expect(after.checks.find((check) => check.kind === 'pending_arrivals')?.count ?? 0).toBe(0);
    await expect(client.reservation.get({ id: later.id })).resolves.toMatchObject({
      status: 'confirmed',
    });
    await expect(
      client.reservation.noShowArrivals({ propertyId, day: yesterday }),
    ).resolves.toEqual({ marked: 0 });
  });
});

describe('paging a check’s records', () => {
  it('pages 120 guests due in 50 at a time, with their stay dates', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await closingHotel(client, 3);
    const propertyId = place.property.id;
    const nights = Array.from({ length: 40 }, (_, night) => night + 1);
    const booked: string[] = [];

    // One at a time: each takes a room the last one left free.
    await inOrder(
      nights.flatMap((night) => place.rooms.map(() => night)),
      async (night) => {
        const reservation = await client.reservation.create({
          ...stayOf(place, night, night + 1),
          guests: [guest],
          confirm: true,
        });

        booked.push(reservation.id);
      },
    );
    const day = daysFromNow(41);

    const first = await client.day.checkItems({ propertyId, day, kind: 'pending_arrivals' });

    const second = await client.day.checkItems({
      propertyId,
      day,
      kind: 'pending_arrivals',
      cursor: first.nextCursor ?? undefined,
    });

    const third = await client.day.checkItems({
      propertyId,
      day,
      kind: 'pending_arrivals',
      cursor: second.nextCursor ?? undefined,
    });

    expect([first.items.length, second.items.length, third.items.length]).toEqual([50, 50, 20]);
    expect(first.nextCursor).not.toBeNull();
    expect(third.nextCursor).toBeNull();

    const paged = [...first.items, ...second.items, ...third.items];

    expect(new Set(paged.map((item) => item.id))).toEqual(new Set(booked));
    expect(first.items[0]).toMatchObject({
      record: 'reservation',
      guest: 'Bat Bold',
      checkIn: daysFromNow(1),
      checkOut: daysFromNow(2),
    });
  });
});

describe('closing with exceptions', () => {
  it('refuses a close that acknowledges only some exceptions and keeps no close', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { propertyId, folioId } = await unpostedNight(client, org);

    await client.folio.addCharge({
      folioId,
      kind: 'room',
      description: 'Room',
      unitPrice: NIGHT / 2,
      serviceDate: yesterday,
    });

    const outlet = await client.outlet.create({ propertyId, name: 'Restaurant' });
    const check = await client.check.open({ outletId: outlet.id, covers: 1 });

    await withOrg(org, (tx) =>
      tx.execute(sql`
        update pms_checks set created_at = now() - interval '3 days' where id = ${check.id}`),
    );

    const { exceptions } = await client.day.audit({ propertyId, day: yesterday });

    expect(exceptions.map((exception) => exception.kind).toSorted()).toEqual([
      'open_checks',
      'room_revenue',
    ]);
    await expect(
      client.day.close({ propertyId, day: yesterday, acknowledged: ['room_revenue'] }),
    ).rejects.toMatchObject({
      code: 'EXCEPTIONS_NOT_ACKNOWLEDGED',
      data: { exceptions: ['open_checks'] },
    });
    await expect(
      withOrg(org, (tx) => tx.select().from(dayCloses).where(eq(dayCloses.propertyId, propertyId))),
    ).resolves.toEqual([]);
  });
});
