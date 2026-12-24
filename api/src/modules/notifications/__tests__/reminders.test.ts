import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS, REMIND_JOB } from '#/core.ts';
import { addMember, sentNotifications, sentToGuests } from '#/test/fake-team.ts';
import {
  clientAs,
  daysFromNow,
  givePmsRole,
  guest,
  hotel,
  newOrg,
  stayOf,
} from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, serveApi } from '#/test/jobs.ts';
import { logger } from '#/runtime/logger.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const at = (days: number, time: string) => {
  const day = daysFromNow(days);

  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${day}T${time}:00Z`));
};

const remind = async (org: string) => {
  expect(await runJob(org, REMIND_JOB)).toBe(204);
};

const managers = async (org: string) => {
  addMember(org, `owner-${org}`, 'owner');
  addMember(org, `admin-${org}`, 'admin');
  addMember(org, `maid-${org}`, 'member', true, [PERMISSIONS.housekeepingWork]);
  // Given before the hotel is made, so to every property.
  await givePmsRole(org, `maid-${org}`, [PERMISSIONS.housekeepingWork, PERMISSIONS.propertyAll]);

  return [`owner-${org}`, `admin-${org}`];
};

const told = (org: string, kind: string) =>
  sentNotifications(org).filter((notification) => notification.kind === kind);

describe('reminders', () => {
  it('sends the day at the hotel once, from 7:00 hotel time', async () => {
    const org = newOrg();
    const people = await managers(org);
    const client = clientAs(org);
    const place = await hotel(client, 2);

    await client.reservation.create({ ...stayOf(place, 0, 2), guests: [guest], confirm: true });

    const info = vi.spyOn(logger, 'info');
    const jobsDone = () => info.mock.calls.filter(([, message]) => message === 'job done');

    at(0, '06:30');
    await remind(org);
    expect(told(org, 'pms.reminder.today')).toEqual([]);
    expect(jobsDone()).toEqual([]);

    at(0, '07:05');
    await remind(org);
    at(0, '08:05');
    await remind(org);
    expect(jobsDone()).toEqual([[{ orgId: org, job: REMIND_JOB, done: 2 }, 'job done']]);

    expect(told(org, 'pms.reminder.today')).toEqual([
      expect.objectContaining({
        userIds: people,
        title: 'Test Hotel today: arrivals 1, departures 0',
        link: `/pms/front-desk?property=${place.property.id}`,
      }),
    ]);
  });

  it('keeps each hotel on its own clock', async () => {
    const org = newOrg();
    const people = await managers(org);
    const client = clientAs(org);
    const place = await hotel(client, 2);

    await client.property.update({ id: place.property.id, timezone: 'Asia/Ulaanbaatar' });
    await client.reservation.create({ ...stayOf(place, 1, 2), guests: [guest], confirm: true });

    at(0, '22:30');
    await remind(org);
    expect(told(org, 'pms.reminder.today')).toEqual([]);

    at(0, '23:30');
    await remind(org);

    expect(told(org, 'pms.reminder.today')).toEqual([
      expect.objectContaining({
        userIds: people,
        title: 'Test Hotel today: arrivals 1, departures 0',
      }),
    ]);
  });

  it('tells the team who has not arrived by 20:00, and the guest arriving tomorrow', async () => {
    const org = newOrg();
    const people = await managers(org);
    const client = clientAs(org);
    const place = await hotel(client, 3);
    const { guestMessages } = await client.settings.get({ propertyId: place.property.id });

    await client.settings.update({
      propertyId: place.property.id,
      guestMessages: guestMessages.map((rule) =>
        rule.message === 'pms.guest.arriving' ? { ...rule, on: true } : rule,
      ),
    });

    const late = await client.reservation.create({
      ...stayOf(place, 0, 1),
      guests: [guest],
      confirm: true,
    });

    const tomorrow = await client.reservation.create({
      ...stayOf(place, 1, 2),
      guests: [guest],
      confirm: true,
    });

    const { customerId } = await client.reservation.get({ id: tomorrow.id });

    at(0, '10:30');
    await remind(org);
    at(0, '19:30');
    await remind(org);
    expect(told(org, 'pms.reminder.not_arrived')).toEqual([]);

    at(0, '20:00');
    await remind(org);
    expect(told(org, 'pms.reminder.not_arrived')).toHaveLength(1);

    at(0, '21:00');
    await remind(org);

    expect(told(org, 'pms.reminder.not_arrived')).toEqual([
      expect.objectContaining({
        userIds: people,
        title: 'Test Hotel: not arrived yet, 1',
        body: late.number,
      }),
    ]);
    expect(sentToGuests(org)).toEqual([
      expect.objectContaining({
        kind: 'pms.guest.arriving',
        customerIds: [customerId],
        title: `Test Hotel: see you tomorrow, booking ${tomorrow.number}`,
        entityId: tomorrow.id,
      }),
    ]);

    at(1, '20:00');
    await remind(org);

    // The guest due yesterday is still expected, so the next evening names both.
    expect(told(org, 'pms.reminder.not_arrived').map(({ body }) => body)).toEqual([
      late.number,
      `${late.number}, ${tomorrow.number}`,
    ]);
  });

  it('flags a guest still in after check-out, and overdue cleaning to the person given it', async () => {
    const org = newOrg();
    const people = await managers(org);
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const roomId = place.rooms[0]?.id ?? '';

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });

    const task = await client.housekeeping.create({
      roomId: place.rooms[1]?.id ?? '',
      type: 'deep_clean',
      dueAt: new Date(`${daysFromNow(1)}T09:00:00Z`),
    });

    await client.housekeeping.assign({ id: task.id, assigneeId: `maid-${org}` });

    at(1, '11:30');
    await remind(org);
    expect(told(org, 'pms.reminder.late_checkout')).toEqual([]);

    at(1, '12:30');
    await remind(org);

    expect(told(org, 'pms.reminder.late_checkout')).toEqual([
      expect.objectContaining({
        userIds: people,
        title: 'Test Hotel: past check-out (12:00), 1',
        body: reservation.number,
      }),
    ]);
    expect(told(org, 'pms.reminder.cleaning_overdue')).toEqual([
      expect.objectContaining({
        userIds: [`maid-${org}`],
        link: `/pms/housekeeping/${task.id}?property=${place.property.id}`,
      }),
    ]);
  });
});
