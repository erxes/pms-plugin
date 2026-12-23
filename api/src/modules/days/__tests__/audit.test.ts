import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { dayCloses } from '#/db/schema/dayCloses.ts';
import { clientAs, daysFromNow, guest, NIGHT, newOrg, stayOf } from '#/test/helpers.ts';
import { missedArrival, moveStay, nightHotel, unpostedNight } from './fixtures.ts';

const yesterday = daysFromNow(-1);

describe('night audit', () => {
  it('refuses the close while a guest due yesterday is not checked in, and keeps the attempt', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { propertyId, reservation } = await missedArrival(client, org, false);

    const audit = await client.day.audit({ propertyId });

    expect(audit).toMatchObject({ day: yesterday, today: daysFromNow(0), close: null, behind: 1 });
    expect(audit.checks.find((check) => check.kind === 'pending_arrivals')).toEqual({
      kind: 'pending_arrivals',
      blocks: true,
      count: 1,
      items: [
        {
          record: 'reservation',
          id: reservation.id,
          label: reservation.number,
          guest: 'Bat Bold',
          room: null,
          since: null,
          checkIn: daysFromNow(-1),
          checkOut: daysFromNow(1),
        },
      ],
    });

    await expect(client.day.close({ propertyId, day: yesterday })).rejects.toMatchObject({
      code: 'DAY_NOT_READY',
      data: { checks: ['pending_arrivals'] },
    });
    await expect(client.day.audit({ propertyId })).resolves.toMatchObject({
      close: null,
      attempts: [
        {
          attemptedBy: `user-${org}`,
          closed: false,
          reasons: [{ kind: 'pending_arrivals', count: 1 }],
        },
      ],
    });

    await client.reservation.noShow({ id: reservation.id });

    await expect(client.day.close({ propertyId, day: yesterday })).resolves.toMatchObject({
      day: yesterday,
      closedBy: `user-${org}`,
    });
    await expect(client.day.audit({ propertyId, day: yesterday })).resolves.toMatchObject({
      behind: 0,
      close: { closedBy: `user-${org}` },
      checks: [],
      attempts: [{ closed: true, reasons: [] }, { closed: false }],
    });
  });

  it('lists no checks for a locked day, so what stands open shows on the next one', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { propertyId, reservation } = await missedArrival(client, org, false);

    await withOrg(org, (tx) =>
      tx.insert(dayCloses).values({
        orgId: org,
        propertyId,
        day: yesterday,
        rooms: 1,
        sold: 0,
        roomRevenue: 0,
        revenue: 0,
        paid: 0,
        arrivals: 1,
        departures: 0,
        noShows: 0,
      }),
    );

    await expect(client.day.audit({ propertyId, day: yesterday })).resolves.toMatchObject({
      close: { closedBy: null },
      locked: true,
      checks: [],
    });
    // The day before the first close locked with it, though it has no close of its own.
    await expect(client.day.audit({ propertyId, day: daysFromNow(-2) })).resolves.toMatchObject({
      close: null,
      locked: true,
      checks: [],
      exceptions: [],
    });

    const next = await client.day.audit({ propertyId, day: daysFromNow(0) });

    expect(next.locked).toBe(false);
    expect(next.checks.find((check) => check.kind === 'pending_arrivals')?.items).toEqual([
      expect.objectContaining({ id: reservation.id }),
    ]);
  });

  it('lets an unchecked arrival through when the close marks no-shows', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { propertyId, reservation } = await missedArrival(client, org, true);

    const { checks } = await client.day.audit({ propertyId });

    expect(checks.find((check) => check.kind === 'pending_arrivals')).toMatchObject({
      blocks: false,
      count: 1,
    });
    await expect(client.day.close({ propertyId, day: yesterday })).resolves.toMatchObject({
      noShows: 1,
    });
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      status: 'no_show',
    });
  });

  it('closes only the next day that has ended', async () => {
    const client = clientAs(newOrg());
    const propertyId = (await nightHotel(client)).property.id;

    await expect(client.day.close({ propertyId, day: daysFromNow(0) })).rejects.toMatchObject({
      code: 'DAY_CLOSED',
      data: { closedThrough: null },
    });
    await expect(client.day.close({ propertyId, day: daysFromNow(-2) })).rejects.toMatchObject({
      code: 'DAY_CLOSED',
    });

    await client.day.close({ propertyId, day: yesterday });

    await expect(client.day.close({ propertyId, day: yesterday })).rejects.toMatchObject({
      code: 'DAY_CLOSED',
      data: { closedThrough: yesterday },
    });
  });

  it('waits for the cash shifts open in the day to close', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const propertyId = (await nightHotel(client)).property.id;

    await client.settings.update({ propertyId, cashShifts: true });
    const drawer = await client.drawer.add({ propertyId, name: 'Front desk' });
    const shift = await client.shift.open({ propertyId, drawerId: drawer.id, counted: 0 });

    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_drawer_shifts set opened_at = now() - interval '2 days' where id = ${shift.id}`,
      ),
    );

    const { checks } = await client.day.audit({ propertyId });

    expect(checks.find((check) => check.kind === 'open_shifts')).toMatchObject({
      blocks: true,
      count: 1,
      items: [{ record: 'shift', id: shift.id, label: 'Front desk' }],
    });
    await expect(client.day.close({ propertyId, day: yesterday })).rejects.toMatchObject({
      code: 'DAY_NOT_READY',
      data: { checks: ['open_shifts'] },
    });

    await client.shift.close({ shiftId: shift.id, counted: 0, leftInDrawer: 0 });

    await expect(client.day.close({ propertyId, day: yesterday })).resolves.toMatchObject({
      day: yesterday,
    });
  });

  it('waits for a guest due out to leave or stay longer', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await nightHotel(client);
    const propertyId = place.property.id;

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    const stay = await client.stay.checkIn({ reservationId: reservation.id });

    await moveStay(org, reservation.id, -2);

    const { checks } = await client.day.audit({ propertyId });

    expect(checks.find((check) => check.kind === 'pending_departures')).toMatchObject({
      blocks: true,
      items: [{ id: reservation.id, guest: 'Bat Bold', room: place.rooms[0]?.number }],
    });
    await expect(client.day.close({ propertyId, day: yesterday })).rejects.toMatchObject({
      code: 'DAY_NOT_READY',
      data: { checks: ['pending_departures'] },
    });

    await client.stay.checkOut({ id: stay.id, leaveBalance: true });

    const { exceptions } = await client.day.audit({ propertyId });

    await expect(
      client.day.close({
        propertyId,
        day: yesterday,
        acknowledged: exceptions.map((exception) => exception.kind),
      }),
    ).resolves.toMatchObject({ day: yesterday });
  });

  it('finds a night stayed with no room charge, and keeps the difference once acknowledged', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { propertyId, reservation, folioId } = await unpostedNight(client, org);

    const audit = await client.day.audit({ propertyId });

    expect(audit.checks.find((check) => check.kind === 'missing_postings')).toMatchObject({
      blocks: true,
      count: 1,
      items: [{ record: 'reservation', id: reservation.id, guest: 'Bat Bold' }],
    });
    expect(audit.reconciliation?.rooms).toEqual({ nights: 1, expected: NIGHT, posted: 0 });
    await expect(client.day.close({ propertyId, day: yesterday })).rejects.toMatchObject({
      code: 'DAY_NOT_READY',
      data: { checks: ['missing_postings'] },
    });

    await client.folio.addCharge({
      folioId,
      kind: 'room',
      description: 'Room',
      unitPrice: NIGHT / 2,
      serviceDate: yesterday,
    });

    const posted = await client.day.audit({ propertyId });

    expect(posted.checks.find((check) => check.kind === 'missing_postings')?.count).toBe(0);
    expect(posted.exceptions).toEqual([{ kind: 'room_revenue', count: null, amount: -NIGHT / 2 }]);
    await expect(client.day.close({ propertyId, day: yesterday })).rejects.toMatchObject({
      code: 'EXCEPTIONS_NOT_ACKNOWLEDGED',
      data: { exceptions: ['room_revenue'] },
    });
    await expect(
      client.day.close({ propertyId, day: yesterday, acknowledged: ['room_revenue'] }),
    ).resolves.toMatchObject({
      exceptions: [{ kind: 'room_revenue', amount: -NIGHT / 2 }],
      reconciliation: { rooms: { nights: 1, expected: NIGHT, posted: NIGHT / 2 } },
    });
  });

  it('counts the days still open, oldest first', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const propertyId = (await nightHotel(client)).property.id;

    await withOrg(org, (tx) =>
      tx.insert(dayCloses).values({
        orgId: org,
        propertyId,
        day: daysFromNow(-4),
        rooms: 1,
        sold: 0,
        roomRevenue: 0,
        revenue: 0,
        paid: 0,
        arrivals: 0,
        departures: 0,
        noShows: 0,
      }),
    );

    await expect(client.day.audit({ propertyId })).resolves.toMatchObject({
      day: daysFromNow(-3),
      nextDay: daysFromNow(-3),
      behind: 3,
    });
    await expect(client.day.close({ propertyId, day: yesterday })).rejects.toMatchObject({
      code: 'DAY_CLOSED',
    });
    await client.day.close({ propertyId, day: daysFromNow(-3) });
    await expect(client.day.audit({ propertyId })).resolves.toMatchObject({
      day: daysFromNow(-2),
      behind: 2,
    });
  });
});
