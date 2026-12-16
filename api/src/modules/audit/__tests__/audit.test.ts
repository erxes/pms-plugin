import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { ALL, clientAs, daysFromNow, hotel, newOrg, stayOf } from '#/test/helpers.ts';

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
