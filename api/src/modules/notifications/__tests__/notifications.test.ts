import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { NOTIFY_JOB, PERMISSIONS } from '#/core.ts';
import { addProduct } from '#/test/fake-core.ts';
import { payInvoice } from '#/test/fake-payments.ts';
import { addMember, sentNotifications, setNotificationsDown } from '#/test/fake-team.ts';
import {
  clientAs,
  daysFromNow,
  givePmsRole,
  guest,
  hotel,
  newOrg,
  stayOf,
} from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

const team = async (org: string) => {
  const ids = {
    owner: `owner-${org}`,
    admin: `admin-${org}`,
    desk: `desk-${org}`,
    maid: `maid-${org}`,
    technician: `technician-${org}`,
  };

  addMember(org, ids.owner, 'owner');
  addMember(org, ids.admin, 'admin');
  addMember(org, ids.desk);
  addMember(org, ids.maid, 'member', true, [PERMISSIONS.housekeepingWork]);
  // Given before the hotel is made, so to every property.
  await givePmsRole(org, ids.maid, [PERMISSIONS.housekeepingWork, PERMISSIONS.propertyAll]);
  addMember(org, ids.technician, 'member', true, [PERMISSIONS.maintenanceWork]);
  await givePmsRole(org, ids.technician, [PERMISSIONS.maintenanceWork, PERMISSIONS.propertyAll]);
  addMember(org, `gone-${org}`, 'admin', false);

  return ids;
};

/** A day as notices write it: `11/20`. */
const shortDay = new Intl.DateTimeFormat('en-US', {
  month: 'numeric',
  day: 'numeric',
  timeZone: 'UTC',
});

const sent = (org: string, kind: string) =>
  sentNotifications(org).filter((notification) => notification.kind === kind);

const notifyAnswers = async (org: string, again = false) =>
  (await runQueuedJobs(org, again))
    .filter((job) => job.name === NOTIFY_JOB)
    .map(({ status }) => status);

describe('team notifications', () => {
  it('tells owners and admins about a new reservation, opening it, but not the member who made it', async () => {
    const org = newOrg();
    const ids = await team(org);
    const place = await hotel(clientAs(org), 3);

    const reservation = await clientAs(org, undefined, ids.desk).reservation.create(
      stayOf(place, 3, 5),
    );

    await runQueuedJobs(org);

    expect(sent(org, 'pms.reservation.created')).toEqual([
      expect.objectContaining({
        userIds: [ids.owner, ids.admin],
        title: `New reservation ${reservation.number}`,
        link: `/pms/reservations/${reservation.id}?property=${place.property.id}`,
        actorUserId: ids.desk,
      }),
    ]);
  });

  it('sends to the people picked for it, and nothing once it is turned off', async () => {
    const org = newOrg();
    const ids = await team(org);
    const client = clientAs(org);
    const place = await hotel(client, 3);
    const { notifications } = await client.settings.get({ propertyId: place.property.id });

    const pick = (change: Partial<(typeof notifications)[number]>) =>
      client.settings.update({
        propertyId: place.property.id,
        notifications: notifications.map((rule) =>
          rule.notice === 'pms.reservation.created' ? { ...rule, ...change } : rule,
        ),
      });

    await pick({ roles: [], userIds: [ids.maid] });
    await client.reservation.create(stayOf(place, 3, 4));
    await runQueuedJobs(org);

    expect(sent(org, 'pms.reservation.created').map(({ userIds }) => userIds)).toEqual([
      [ids.maid],
    ]);

    await pick({ on: false });
    await client.reservation.create(stayOf(place, 3, 4));
    await runQueuedJobs(org);

    expect(sent(org, 'pms.reservation.created')).toHaveLength(1);
  });

  it('sends to the members of the PMS roles picked, and to core’s owner when picked', async () => {
    const org = newOrg();
    const ids = await team(org);
    const client = clientAs(org);
    const place = await hotel(client, 3);
    const { notifications } = await client.settings.get({ propertyId: place.property.id });

    await client.settings.update({
      propertyId: place.property.id,
      notifications: notifications.map((rule) =>
        rule.notice === 'pms.reservation.created'
          ? { ...rule, roles: ['owner', `test-role-${org}-${ids.maid}`] }
          : rule,
      ),
    });
    await client.reservation.create(stayOf(place, 3, 4));
    await runQueuedJobs(org);

    expect(sent(org, 'pms.reservation.created').map(({ userIds }) => userIds.toSorted())).toEqual([
      [ids.maid, ids.owner].toSorted(),
    ]);
  });

  it('sends once when core delivers the job again', async () => {
    const org = newOrg();

    await team(org);

    const client = clientAs(org);
    const place = await hotel(client, 3);

    await client.reservation.create(stayOf(place, 3, 4));
    await runQueuedJobs(org);
    await runQueuedJobs(org, true);

    expect(sent(org, 'pms.reservation.created')).toHaveLength(1);
  });

  it('books even while notifications fail, and sends them when core is back', async () => {
    const org = newOrg();

    await team(org);

    const client = clientAs(org);
    const place = await hotel(client, 3);

    await runQueuedJobs(org);
    setNotificationsDown(org, true);

    const reservation = await client.reservation.create({ ...stayOf(place, 3, 4), confirm: true });

    expect(reservation.status).toBe('confirmed');
    expect(await notifyAnswers(org)).toContain(500);

    setNotificationsDown(org, false);

    expect(await notifyAnswers(org, true)).not.toContain(500);
    expect(sent(org, 'pms.reservation.created')).toHaveLength(1);
  });

  it('tells the person given a cleaning task, and who took the money', async () => {
    const org = newOrg();
    const ids = await team(org);
    const desk = clientAs(org, undefined, ids.desk);
    const place = await hotel(clientAs(org), 3);
    const roomId = place.rooms[0]?.id ?? '';

    const task = await clientAs(org).housekeeping.create({ roomId, type: 'deep_clean' });

    await clientAs(org).housekeeping.assign({ id: task.id, assigneeId: ids.maid });

    const reservation = await desk.reservation.create({ ...stayOf(place, 3, 4), guests: [guest] });
    const { folio } = await desk.reservation.get({ id: reservation.id });

    await clientAs(org).payment.record({ folioId: folio.id, method: 'cash', amount: 50_000 });
    await runQueuedJobs(org);

    expect(sent(org, 'pms.housekeeping.assigned')).toEqual([
      expect.objectContaining({
        userIds: [ids.maid],
        title: `Cleaning for you: room ${place.rooms[0]?.number}, deep clean`,
        link: `/pms/housekeeping/${task.id}?property=${place.property.id}`,
      }),
    ]);
    expect(sent(org, 'pms.payment.received')).toEqual([
      expect.objectContaining({
        userIds: [ids.desk, ids.owner, ids.admin],
        link: `/pms/reservations/${reservation.id}?property=${place.property.id}`,
      }),
    ]);
  });

  it('tells the team once about an online payment, however often it is refreshed', async () => {
    const org = newOrg();
    const ids = await team(org);
    const desk = clientAs(org, undefined, ids.desk);
    const place = await hotel(clientAs(org), 3);

    const reservation = await desk.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await desk.stay.checkIn({ reservationId: reservation.id });

    const { folio } = await desk.reservation.get({ id: reservation.id });
    const payment = await desk.payment.request({ folioId: folio.id });

    payInvoice(org, payment.invoiceId ?? '');
    await desk.payment.refresh({ paymentId: payment.id });
    await runQueuedJobs(org);
    addMember(org, `late-${org}`, 'admin');
    await desk.payment.refresh({ paymentId: payment.id });
    await runQueuedJobs(org);

    expect(sent(org, 'pms.payment.received').map(({ userIds }) => userIds)).toEqual([
      [ids.desk, ids.owner, ids.admin],
    ]);
  });

  it('tells managers when the last room of a type is sold', async () => {
    const org = newOrg();
    const ids = await team(org);
    const client = clientAs(org);
    const place = await hotel(client, 1);

    await client.reservation.create({ ...stayOf(place, 3, 5), confirm: true });
    await runQueuedJobs(org);

    const [soldOut, ...more] = sent(org, 'pms.availability.sold_out');

    expect(more).toEqual([]);
    expect(soldOut?.userIds).toEqual([ids.owner, ids.admin]);
    expect(soldOut?.title).toMatch(/^Standard sold out: /);
  });

  it('tells managers what a guest in the house ordered, but not the one who took the order', async () => {
    const org = newOrg();
    const ids = await team(org);
    const client = clientAs(org);
    const place = await hotel(client);
    const product = await addProduct(org, { name: 'Massage', kind: 'service', price: 8_000_000 });

    const massage = await client.service.create({
      propertyId: place.property.id,
      productId: product.id,
    });

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });

    const wantedAt = new Date(`${daysFromNow(0)}T10:00:00Z`);

    const order = await clientAs(org, undefined, ids.owner).serviceOrder.create({
      reservationId: reservation.id,
      serviceId: massage.id,
      quantity: 2,
      wantedAt,
      note: 'Strong pressure',
    });

    await runQueuedJobs(org);

    expect(sent(org, 'pms.service.ordered')).toEqual([
      expect.objectContaining({
        userIds: [ids.admin],
        title: 'Service ordered: Massage ×2, room 101',
        body: `Test Hotel · ${shortDay.format(wantedAt)}, 10:00 · Strong pressure`,
        link: `/pms/service-orders/${order.id}?property=${place.property.id}`,
        actorUserId: ids.owner,
      }),
    ]);
  });

  it('tells the member a new maintenance order is given to', async () => {
    const org = newOrg();
    const ids = await team(org);
    const place = await hotel(clientAs(org), 1);

    const order = await clientAs(org).maintenance.create({
      propertyId: place.property.id,
      roomId: place.rooms[0]?.id,
      description: 'Tap drips',
      assigneeId: ids.technician,
    });

    await runQueuedJobs(org);

    expect(sent(org, 'pms.maintenance.assigned')).toEqual([
      expect.objectContaining({
        userIds: [ids.technician],
        link: `/pms/maintenance/${order.id}?property=${place.property.id}`,
      }),
    ]);
  });
});
