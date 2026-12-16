import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { DAY_CLOSE_JOB, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import {
  ALL,
  type Client,
  clientAs,
  daysFromNow,
  guest,
  hotel,
  newOrg,
  stayOf,
} from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, serveApi } from '#/test/jobs.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

/** A hotel whose day closes at midnight, with a guest due yesterday the desk never checked in. */
const deskWithMissedArrival = async (client: Client, org: string) => {
  const place = await hotel(client, 1);
  const propertyId = place.property.id;

  await client.settings.update({ propertyId, dayClosesAt: '00:00', autoNoShow: false });

  const reservation = await client.reservation.create({
    ...stayOf(place, 1, 3),
    guests: [guest],
    confirm: true,
  });

  await withOrg(org, (tx) =>
    tx.execute(
      sql`update pms_reservations set check_in = ${daysFromNow(-1)}, check_out = ${daysFromNow(1)} where id = ${reservation.id}`,
    ),
  );

  return { propertyId, reservation };
};

const closesOf = async (client: Client, propertyId: string) =>
  (await client.day.list({ propertyId, from: daysFromNow(-7), to: daysFromNow(0) })).days;

const lateMinibar = (client: Client, folioId: string, sourceId: string) =>
  client.folio.addCharge({
    folioId,
    description: 'Minibar',
    unitPrice: 5_000,
    sourceType: 'pos',
    sourceId,
    serviceDate: daysFromNow(-1),
  });

describe('night audit', () => {
  it('shows what is open at the end of yesterday and closes it by hand', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { propertyId, reservation } = await deskWithMissedArrival(client, org);
    const yesterday = daysFromNow(-1);

    const audit = await client.day.audit({ propertyId });

    expect(audit).toMatchObject({ day: yesterday, today: daysFromNow(0), close: null });
    expect(audit.checks.find((check) => check.kind === 'pending_arrivals')).toEqual({
      kind: 'pending_arrivals',
      blocks: false,
      count: 1,
      items: [{ record: 'reservation', id: reservation.id, label: reservation.number }],
    });

    await expect(client.day.close({ propertyId, day: yesterday })).resolves.toMatchObject({
      day: yesterday,
      closedBy: `user-${org}`,
    });
    await runJob(org, DAY_CLOSE_JOB);

    expect(await closesOf(client, propertyId)).toMatchObject([
      { day: yesterday, closedBy: `user-${org}`, reopenedAt: null },
    ]);
    await expect(client.day.audit({ propertyId, day: yesterday })).resolves.toMatchObject({
      close: { closedBy: `user-${org}` },
    });
  });

  it('closes only the next day that has ended', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { propertyId } = await deskWithMissedArrival(client, org);

    await expect(client.day.close({ propertyId, day: daysFromNow(0) })).rejects.toMatchObject({
      code: 'DAY_CLOSED',
      data: { closedThrough: null },
    });
    await expect(client.day.close({ propertyId, day: daysFromNow(-2) })).rejects.toMatchObject({
      code: 'DAY_CLOSED',
    });

    await client.day.close({ propertyId, day: daysFromNow(-1) });

    await expect(client.day.close({ propertyId, day: daysFromNow(-1) })).rejects.toMatchObject({
      code: 'DAY_CLOSED',
      data: { closedThrough: daysFromNow(-1) },
    });
  });

  it('waits for the cash shifts open in the day to close', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { propertyId } = await deskWithMissedArrival(client, org);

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
    await expect(client.day.close({ propertyId, day: daysFromNow(-1) })).rejects.toMatchObject({
      code: 'SHIFTS_IN_USE',
      data: { drawers: ['Front desk'] },
    });

    await client.shift.close({ shiftId: shift.id, counted: 0, leftInDrawer: 0 });

    await expect(client.day.close({ propertyId, day: daysFromNow(-1) })).resolves.toMatchObject({
      day: daysFromNow(-1),
    });
  });

  it('reopens the latest day with a reason, and only a member closes it again', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { propertyId, reservation } = await deskWithMissedArrival(client, org);
    const yesterday = daysFromNow(-1);
    const folioId = (await client.reservation.get({ id: reservation.id })).folio.id;

    await runJob(org, DAY_CLOSE_JOB);
    await expect(lateMinibar(client, folioId, 'minibar-1')).rejects.toMatchObject({
      code: 'DAY_CLOSED',
    });

    await expect(
      client.day.reopen({ propertyId, day: daysFromNow(-2), reason: 'Missed minibar' }),
    ).rejects.toMatchObject({ code: 'DAY_CLOSED', data: { closedThrough: yesterday } });
    await expect(
      client.day.reopen({ propertyId, day: yesterday, reason: 'Missed minibar' }),
    ).resolves.toMatchObject({ reopenedBy: `user-${org}`, reopenReason: 'Missed minibar' });

    await runJob(org, DAY_CLOSE_JOB);
    await expect(lateMinibar(client, folioId, 'minibar-2')).resolves.toMatchObject({
      serviceDate: yesterday,
    });
    await expect(client.day.audit({ propertyId })).resolves.toMatchObject({
      day: yesterday,
      close: null,
    });

    await client.day.close({ propertyId, day: yesterday });

    expect(await closesOf(client, propertyId)).toMatchObject([
      { day: yesterday, closedBy: `user-${org}`, reopenedAt: null, revenue: 5_000 },
      { day: yesterday, closedBy: null, reopenReason: 'Missed minibar' },
    ]);
  });

  it('needs its own permissions and keeps to the member’s organisation', async () => {
    const org = newOrg();
    const owner = clientAs(org);
    const { propertyId } = await deskWithMissedArrival(owner, org);

    const desk = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.dayReopen),
    );

    const reports = clientAs(org, [PERMISSIONS.view, PERMISSIONS.reportView]);

    await desk.day.close({ propertyId, day: daysFromNow(-1) });

    await expect(
      desk.day.reopen({ propertyId, day: daysFromNow(-1), reason: 'Mistake' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(reports.day.audit({ propertyId })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(clientAs(newOrg()).day.audit({ propertyId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
