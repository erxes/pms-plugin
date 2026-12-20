import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import {
  ALL,
  auditEntriesOf,
  clientAs,
  daysFromNow,
  eventsOf,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

const noOverride = ALL.filter((action) => action !== PERMISSIONS.priceOverride);

const waiveRefused = (what: string) => ({
  code: 'NOT_ALLOWED',
  message: `You need the ${PERMISSIONS.priceOverride} permission to waive the ${what} fee`,
  data: { permission: PERMISSIONS.priceOverride },
});

/** Moves a reservation's dates, as the days passing would. */
const backdate = (org: string, id: string, checkIn: number, checkOut: number) =>
  withOrg(org, (tx) =>
    tx.execute(
      sql`update pms_reservations set check_in = ${daysFromNow(checkIn)}, check_out = ${daysFromNow(checkOut)}, held_until = null where id = ${id}`,
    ),
  );

const endedEvent = async (org: string, type: string) =>
  (await eventsOf(org)).find((event) => event.type === type);

describe('ending a reservation', () => {
  it('tells the activity and the audit what a cancellation cost and what is owed back', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create({ ...stayOf(place, 3, 5), confirm: true });
    const { folio } = await client.reservation.get({ id: reservation.id });

    await client.payment.record({ folioId: folio.id, method: 'cash', amount: 30_000 });
    await client.reservation.cancel({ id: reservation.id, reason: 'Plans changed' });

    const event = await endedEvent(org, 'pms.reservation.cancelled');

    expect(event).toMatchObject({
      entity_type: 'pms.reservation',
      entity_id: reservation.id,
      summary: `Reservation ${reservation.number} cancelled: Plans changed`,
      payload: { reason: 'Plans changed', fee: 0, refundDue: 30_000 },
    });
    expect(
      (await auditEntriesOf(org)).find((entry) => entry.action === 'pms.reservation.cancelled'),
    ).toEqual({
      action: 'pms.reservation.cancelled',
      targetType: 'reservation',
      targetId: reservation.id,
      changes: { from: 'confirmed', reason: 'Plans changed', fee: 0 },
    });
  });

  it('owes nothing back when the fee is more than was paid', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create({ ...stayOf(place, 0, 2), confirm: true });

    const ended = await client.reservation.noShow({ id: reservation.id });
    const event = await endedEvent(org, 'pms.reservation.no_show');

    expect(ended.cancelReason).toBeNull();
    expect(event).toMatchObject({
      summary: `Reservation ${reservation.number} did not arrive`,
      payload: { fee: NIGHT, refundDue: 0 },
    });
    expect(event?.payload).not.toHaveProperty('reason');
    expect(
      (await auditEntriesOf(org)).find((entry) => entry.action === 'pms.reservation.no_show'),
    ).toMatchObject({ changes: { from: 'confirmed', fee: NIGHT } });
  });
});

describe('confirming', () => {
  it('refuses a reservation that ends today, naming the day', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create(stayOf(place, 1, 2));

    await backdate(org, reservation.id, -1, 0);

    await expect(client.reservation.confirm({ id: reservation.id })).rejects.toMatchObject({
      code: 'TOO_LATE',
      message: `${reservation.number} ended on ${daysFromNow(0)}`,
      data: { checkOut: daysFromNow(0) },
    });
  });

  it('confirms a reservation that is still running', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create(stayOf(place, 1, 2));

    await backdate(org, reservation.id, -1, 1);

    await expect(client.reservation.confirm({ id: reservation.id })).resolves.toMatchObject({
      status: 'confirmed',
    });
  });
});

describe('cancelling', () => {
  it('charges no policy fee for a reservation never confirmed', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    await client.ratePlan.update({
      id: place.plan.id,
      cancellationPolicy: [{ withinDays: 7, penaltyPercent: 100 }],
    });

    const reservation = await client.reservation.create(stayOf(place, 2, 3));

    await clientAs(org, noOverride).reservation.cancel({
      id: reservation.id,
      reason: 'Changed',
      waiveFee: true,
    });

    expect(await endedEvent(org, 'pms.reservation.cancelled')).toMatchObject({
      payload: { fee: 0 },
    });
    expect(
      (await auditEntriesOf(org)).find((entry) => entry.action === 'pms.reservation.cancelled'),
    ).toMatchObject({ changes: { from: 'pending' } });
  });

  it('costs a late cancellation the no-show fee only after the arrival day', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const arriving = await client.reservation.create({ ...stayOf(place, 1, 3), confirm: true });
    const late = await client.reservation.create({ ...stayOf(place, 4, 6), confirm: true });

    await backdate(org, arriving.id, 0, 2);
    await backdate(org, late.id, -1, 1);

    await client.reservation.cancel({ id: arriving.id, reason: 'Today' });
    await client.reservation.cancel({ id: late.id, reason: 'Late' });

    const fees = (await eventsOf(org))
      .filter((event) => event.type === 'pms.reservation.cancelled')
      .map((event) => event.payload);

    expect(fees).toMatchObject([
      { reason: 'Today', fee: 0 },
      { reason: 'Late', fee: NIGHT },
    ]);
  });

  it('asks for the price override to waive a fee that is due, naming the job', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    await client.ratePlan.update({
      id: place.plan.id,
      cancellationPolicy: [{ withinDays: 7, penaltyPercent: 50 }],
    });

    const reservation = await client.reservation.create({ ...stayOf(place, 2, 4), confirm: true });
    const clerk = clientAs(org, noOverride);

    await expect(
      clerk.reservation.cancel({ id: reservation.id, reason: 'Changed', waiveFee: true }),
    ).rejects.toMatchObject(waiveRefused('cancellation'));
    await expect(
      client.reservation.cancel({ id: reservation.id, reason: 'Changed', waiveFee: true }),
    ).resolves.toMatchObject({ status: 'cancelled' });
    expect(await endedEvent(org, 'pms.reservation.cancelled')).toMatchObject({
      payload: { fee: 0 },
    });
  });
});

describe('a no-show', () => {
  it('names the arrival day of a guest not due yet', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create({ ...stayOf(place, 1, 2), confirm: true });

    await expect(client.reservation.noShow({ id: reservation.id })).rejects.toMatchObject({
      code: 'NOT_ARRIVED',
      message: `${reservation.number} arrives on ${daysFromNow(1)}: cancel it instead`,
      data: { checkIn: daysFromNow(1) },
    });
  });

  it('asks for the price override to waive its fee, and not when nothing is due', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const clerk = clientAs(org, noOverride);
    const charged = await client.reservation.create({ ...stayOf(place, 0, 2), confirm: true });

    await expect(
      clerk.reservation.noShow({ id: charged.id, waiveFee: true }),
    ).rejects.toMatchObject(waiveRefused('no-show'));
    await expect(clerk.reservation.noShow({ id: charged.id })).resolves.toMatchObject({
      status: 'no_show',
    });

    await client.settings.update({ propertyId: place.property.id, noShowCharge: 'none' });

    const free = await client.reservation.create({ ...stayOf(place, 0, 2), confirm: true });

    await expect(clerk.reservation.noShow({ id: free.id, waiveFee: true })).resolves.toMatchObject({
      status: 'no_show',
    });
    await expect(clerk.reservation.noShow({ id: free.id })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
    });
  });

  it('marks the stays that already ended no-shows at once, each with its fee', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const propertyId = place.property.id;

    const ended = await Promise.all(
      [0, 1].map(() => client.reservation.create({ ...stayOf(place, 0, 1), confirm: true })),
    );

    await Promise.all(ended.map(({ id }) => backdate(org, id, -3, -1)));

    const marked = await client.reservation.noShowMany({
      propertyId,
      ids: ended.map(({ id }) => id),
    });

    expect(marked.map(({ status }) => status)).toEqual(['no_show', 'no_show']);

    const bills = await Promise.all(ended.map(({ id }) => client.reservation.get({ id })));

    expect(bills.map(({ folio }) => folio.totals.charges)).toEqual([NIGHT, NIGHT]);
  });

  it('refuses the whole batch when one is not due, and keeps to its property', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const other = await hotel(client, 1);
    const propertyId = place.property.id;
    const due = await client.reservation.create({ ...stayOf(place, 0, 1), confirm: true });
    const later = await client.reservation.create({ ...stayOf(place, 1, 2), confirm: true });
    const elsewhere = await client.reservation.create({ ...stayOf(other, 0, 1), confirm: true });

    await expect(
      client.reservation.noShowMany({ propertyId, ids: [due.id, later.id] }),
    ).rejects.toMatchObject({ code: 'NOT_ARRIVED', data: { checkIn: daysFromNow(1) } });
    await expect(
      client.reservation.noShowMany({ propertyId, ids: [due.id, elsewhere.id] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(client.reservation.get({ id: due.id })).resolves.toMatchObject({
      status: 'confirmed',
    });
  });
});
