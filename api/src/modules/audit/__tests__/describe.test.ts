import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { asActor } from '#/db/actor.ts';
import { withOrg } from '#/db/client.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('each audit entry', () => {
  it('names its record the way people call it, even once the record is deleted', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const propertyId = place.property.id;
    const reservation = await client.reservation.create({ ...stayOf(place, 3, 5), confirm: true });
    const { folio } = await client.reservation.get({ id: reservation.id });

    await client.payment.record({ folioId: folio.id, method: 'cash', amount: 30_000 });

    const promo = await client.ratePlan.create({ propertyId, code: 'PROMO', name: 'Winter' });

    await client.rate.create({ ratePlanId: promo.id, roomTypeId: place.roomType.id, amount: 1 });
    await withOrg(org, (tx) => tx.execute(sql`delete from pms_rate_plans where id = ${promo.id}`));

    const nameOf = async (recordType: 'reservation' | 'payment' | 'room' | 'rate') =>
      (await client.audit.list({ propertyId, recordType })).items.map((entry) => entry.recordName);

    expect(await nameOf('reservation')).toContain(reservation.number);
    expect(new Set(await nameOf('payment'))).toEqual(new Set([folio.number]));
    expect(await nameOf('room')).toEqual([place.rooms[0]?.number]);
    expect((await client.audit.list({ propertyId, recordId: promo.id })).items).toMatchObject([
      { action: 'deleted', recordName: 'Winter' },
      { action: 'created', recordName: 'Winter' },
    ]);
    expect(await nameOf('rate')).toContain(`${place.plan.name} · ${place.roomType.name}`);

    const found = await client.audit.list({ propertyId, search: reservation.number });

    expect(found.items.map((entry) => entry.recordType)).toContain('reservation');
    expect(found.items.every((entry) => entry.recordName === reservation.number)).toBe(true);

    const search = async (text: string) =>
      (await client.audit.list({ propertyId, search: text })).items;

    const byFolio = await search(folio.number);

    expect(byFolio.map((entry) => entry.recordType)).toContain('payment');
    expect(byFolio.every((entry) => entry.recordName === folio.number)).toBe(true);

    const byRoomType = await search(place.roomType.name);

    expect(byRoomType.map((entry) => entry.recordType)).toEqual(
      expect.arrayContaining(['room_type', 'rate']),
    );
    expect(byRoomType.every((entry) => entry.recordName?.includes(place.roomType.name))).toBe(true);
    expect(await search('Winter')).toMatchObject([
      { action: 'deleted', recordType: 'rate_plan', recordName: 'Winter' },
      { action: 'created', recordType: 'rate_plan', recordName: 'Winter' },
    ]);
  });

  it('says where each change came from, and filters by it', async () => {
    const org = newOrg();
    const client = clientAs(org, undefined, 'user-anna');
    const place = await hotel(client, 1);
    const propertyId = place.property.id;
    const roomId = place.rooms[0]?.id ?? '';

    const renameFrom = (source: string, floor: string) =>
      asActor({ userId: null, source }, () =>
        withOrg(org, (tx) =>
          tx.execute(sql`update pms_rooms set floor = ${floor} where id = ${roomId}`),
        ),
      );

    await client.room.update({ id: roomId, floor: '1' });
    await renameFrom('portal.booking.create', '2');
    await renameFrom('job.channel_booking', '3');
    await renameFrom('job.day_close', '4');
    await renameFrom('job.remind', '5');
    await renameFrom('core.payment.paid', '6');
    await renameFrom('core.customer.updated', '7');
    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_rooms set floor = '8' where id = ${roomId}`),
    );

    const { items } = await client.audit.list({ propertyId, recordType: 'room' });

    expect(items.slice(0, 8).map((entry) => entry.origin)).toEqual([
      'database',
      'core',
      'payment',
      'automation',
      'night_audit',
      'channel',
      'website',
      'staff',
    ]);

    const nightAudit = await client.audit.list({
      propertyId,
      filter: JSON.stringify({
        match: 'all',
        rules: [{ path: 'subject.origin', op: 'in', value: ['night_audit'] }],
      }),
    });

    expect(nightAudit.items).toEqual([
      expect.objectContaining({
        source: 'job.day_close',
        changes: { floor: { from: '3', to: '4' } },
      }),
    ]);
  });
});
