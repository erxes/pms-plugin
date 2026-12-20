import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { ALL, clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import type { AUDITED_RECORDS } from '../rules/records.ts';

const withoutAudit = ALL.filter((action) => action !== PERMISSIONS.auditView);

describe('the audit log', () => {
  it('keeps who changed a reservation, from where, and each field before and after', async () => {
    const org = newOrg();
    const client = clientAs(org, ALL, 'user-anna');
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create({ ...stayOf(place, 3, 5), confirm: true });

    await client.reservation.modify({ id: reservation.id, adults: 2, specialRequests: 'Late' });

    const { items } = await client.audit.list({
      propertyId: place.property.id,
      recordType: 'reservation',
      recordId: reservation.id,
    });

    expect(items[0]).toMatchObject({
      propertyId: place.property.id,
      recordType: 'reservation',
      recordId: reservation.id,
      action: 'updated',
      actorId: 'user-anna',
      source: 'reservation.modify',
      changes: {
        adults: { from: reservation.adults, to: 2 },
        special_requests: { from: reservation.specialRequests, to: 'Late' },
      },
    });
    expect(items.at(-1)).toMatchObject({ action: 'created', source: 'reservation.create' });
  });

  it('keeps a folio payment against the folio’s property', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create({ ...stayOf(place, 3, 5), confirm: true });
    const { folio } = await client.reservation.get({ id: reservation.id });

    await client.payment.record({ folioId: folio.id, method: 'cash', amount: 30_000 });

    const { items } = await client.audit.list({
      propertyId: place.property.id,
      recordType: 'payment',
    });

    expect(items.find((entry) => entry.action === 'created')).toMatchObject({
      source: 'payment.record',
      changes: {
        folio_id: { to: folio.id },
        method: { to: 'cash' },
        amount: { to: 30_000 },
      },
    });
  });

  it('filters by member and time', async () => {
    const org = newOrg();
    const client = clientAs(org, ALL, 'user-anna');
    const place = await hotel(client, 1);

    await clientAs(org, ALL, 'user-bold').room.update({
      id: place.rooms[0]?.id ?? '',
      floor: '3',
    });

    const byBold = await client.audit.list({ propertyId: place.property.id, actorId: 'user-bold' });

    expect(byBold.items).toEqual([
      expect.objectContaining({
        recordType: 'room',
        action: 'updated',
        changes: { floor: { from: '', to: '3' } },
      }),
    ]);
    expect(byBold.totalCount).toBe(1);

    const later = await client.audit.list({
      propertyId: place.property.id,
      from: new Date(`${daysFromNow(1)}T00:00:00Z`),
    });

    expect(later.items).toEqual([]);
  });

  it('cannot be changed or removed, even by a direct query', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    await expect(
      withOrg(org, (tx) => tx.execute(sql`update pms_audit_log set actor_id = 'someone-else'`)),
    ).rejects.toMatchObject({ cause: { message: 'pms_audit_log is append-only' } });
    await expect(
      withOrg(org, (tx) => tx.execute(sql`delete from pms_audit_log`)),
    ).rejects.toMatchObject({ cause: { message: 'pms_audit_log is append-only' } });

    const { totalCount } = await client.audit.list({ propertyId: place.property.id });

    expect(totalCount).toBeGreaterThan(0);
  });

  it('shows nothing of another organisation', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org), 1);
    const other = clientAs(newOrg());

    await expect(other.audit.list({ propertyId: place.property.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    const rows = await withOrg(newOrg(), (tx) =>
      tx.execute(sql`select count(*)::int as count from pms_audit_log`),
    );

    expect(rows.rows[0]).toEqual({ count: 0 });
  });

  it('is refused without the audit permission', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org), 1);

    await expect(
      clientAs(org, withoutAudit).audit.list({ propertyId: place.property.id }),
    ).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.auditView },
    });
  });
});

it('records the bank switch without retaining account details or omitting nullable fields', async () => {
  const client = clientAs(newOrg());
  const { property } = await hotel(client);
  await client.property.setBankTransfer({
    propertyId: property.id,
    on: true,
    bankCode: '050000',
    accountNumber: '5012345678',
    recipient: 'Khan Hotel LLC',
  });
  const { items } = await client.audit.list({ propertyId: property.id, recordType: 'property' });
  expect(items[0]?.changes).toEqual({ bank_transfer_on: { from: false, to: true } });
  expect(items.at(-1)?.changes).toMatchObject({ archived_at: { to: null } });
  expect(items.at(-1)?.changes).not.toHaveProperty('bank_account_number');
});

it('records each guest association under the reservation property', async () => {
  const client = clientAs(newOrg());
  const place = await hotel(client);

  const reservation = await client.reservation.create({
    ...stayOf(place, 2, 4),
    guests: [guest],
    confirm: true,
  });

  const { items } = await client.audit.list({
    propertyId: place.property.id,
    recordType: 'reservation_guest',
  });

  expect(items).toMatchObject([
    { action: 'created', changes: { reservation_id: { to: reservation.id } } },
  ]);
});

it('keeps a deleted rate plan’s cascading rate history in the same property', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  await withOrg(org, (tx) =>
    tx.execute(sql`delete from pms_rate_plans where id = ${place.plan.id}`),
  );
  const { items } = await client.audit.list({ propertyId: place.property.id, recordType: 'rate' });
  expect(items[0]).toMatchObject({
    action: 'deleted',
    source: 'database',
    changes: { rate_plan_id: { from: place.plan.id } },
  });
});

it('records day closes, reopen approvals, cash drawers and shifts', async () => {
  const org = newOrg();
  const desk = clientAs(org, ALL, 'desk');
  const manager = clientAs(org, ALL, 'manager');
  const place = await hotel(desk, 1);
  const propertyId = place.property.id;

  await desk.settings.update({ propertyId, dayClosesAt: '00:00', cashShifts: true });

  const drawer = await desk.drawer.add({ propertyId, name: 'Front desk' });
  const shift = await desk.shift.open({ propertyId, drawerId: drawer.id, counted: 0 });

  await desk.shift.close({ shiftId: shift.id, counted: 0, leftInDrawer: 0 });

  const closed = await desk.day.close({ propertyId, day: daysFromNow(-1) });

  const asked = await desk.approval.request({
    propertyId,
    requestId: crypto.randomUUID(),
    reason: 'Correction',
    action: { type: 'day.reopen', closeId: closed.id },
  });

  await manager.approval.approve({ id: asked.id });

  const entries = async (recordType: (typeof AUDITED_RECORDS)[number], recordId: string) =>
    (await manager.audit.list({ propertyId, recordType, recordId })).items;

  expect(await entries('cash_drawer', drawer.id)).toMatchObject([
    { action: 'created', actorId: 'desk', source: 'drawer.add' },
  ]);
  expect(await entries('shift', shift.id)).toMatchObject([
    { action: 'updated', actorId: 'desk', source: 'shift.close' },
    { action: 'created', actorId: 'desk', source: 'shift.open' },
  ]);
  expect(await entries('day_close', closed.id)).toMatchObject([
    {
      action: 'updated',
      actorId: 'manager',
      source: 'approval.approve',
      changes: { reopen_approved_by: { from: null, to: 'manager' } },
    },
    { action: 'created', actorId: 'desk', source: 'day.close' },
  ]);
  expect((await entries('approval', asked.id))[0]).toMatchObject({
    action: 'updated',
    actorId: 'manager',
    changes: { status: { to: 'approved' } },
  });
});
