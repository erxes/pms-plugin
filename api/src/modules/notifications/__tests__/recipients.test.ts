import { PluginJobDelivery, PluginManifest } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { CANCELLED_ONLINE } from '#/modules/reservations/rules/cancelled.ts';
import { manifest, REMIND_JOB } from '#/core.ts';
import { addMember, sentNotifications } from '#/test/fake-team.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, runQueuedJobs, serveApi } from '#/test/jobs.ts';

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
});

const at = (days: number, time: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${daysFromNow(days)}T${time}:00Z`));
};

const team = (org: string) => {
  const ids = { owner: `owner-${org}`, admin: `admin-${org}`, desk: `desk-${org}` };

  addMember(org, ids.owner, 'owner');
  addMember(org, ids.admin, 'admin');
  addMember(org, ids.desk);
  addMember(org, `maid-${org}`);

  return ids;
};

const sent = (org: string, kind: string) =>
  sentNotifications(org).filter((notification) => notification.kind === kind);

/** The notification as core shows it to a member who reads Mongolian. */
const inMongolian = (notification: { data?: Record<string, unknown> }) => {
  const words = PluginManifest.parse(manifest).translations?.mn ?? {};

  const text = z
    .object({ title: z.string(), values: z.record(z.string(), z.union([z.string(), z.number()])) })
    .parse(notification.data?.text);

  return (words[text.title] ?? '').replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    String(text.values[name]),
  );
};

describe('who a notification reaches, and in what words', () => {
  it('sends the words core needs to say a notification in Mongolian', async () => {
    const org = newOrg();
    const ids = team(org);
    const client = clientAs(org, undefined, ids.desk);
    const place = await hotel(clientAs(org), 2);

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 5),
      channel: 'website',
      guests: [guest],
    });

    await client.reservation.cancel({ id: reservation.id, reason: 'Changed plans' });
    await runQueuedJobs(org);

    const [created] = sent(org, 'pms.reservation.created');
    const [cancelled] = sent(org, 'pms.reservation.cancelled');

    expect(created?.title).toBe(`New reservation ${reservation.number}, from the website`);
    expect(inMongolian(created ?? {})).toBe(`Шинэ захиалга ${reservation.number}, вэбсайтаас`);
    expect(inMongolian(cancelled ?? {})).toBe(`${reservation.number} захиалга цуцлагдлаа`);
  });

  it('says in the title that the guest cancelled on the website, with dates in numbers', async () => {
    const org = newOrg();
    const ids = team(org);
    const client = clientAs(org, undefined, ids.desk);
    const place = await hotel(clientAs(org), 2);

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 5),
      guests: [guest],
    });

    await client.reservation.cancel({ id: reservation.id, reason: CANCELLED_ONLINE });
    await runQueuedJobs(org);

    const [cancelled] = sent(org, 'pms.reservation.cancelled');

    expect(inMongolian(cancelled ?? {})).toBe(
      `${reservation.number} захиалгыг зочин вэбсайтаас цуцаллаа`,
    );
    expect(cancelled?.body).toMatch(/ · \d{1,2}\/\d{1,2} – \d{1,2}\/\d{1,2}$/);
  });

  it('tells owners and admins that a cleaned room waits for inspection', async () => {
    const org = newOrg();
    const ids = team(org);
    const place = await hotel(clientAs(org), 1);

    await clientAs(org).settings.update({
      propertyId: place.property.id,
      requireInspection: true,
    });

    const task = await clientAs(org, undefined, ids.desk).housekeeping.create({
      roomId: place.rooms[0]?.id ?? '',
      type: 'touch_up',
    });

    await clientAs(org, undefined, `maid-${org}`).housekeeping.complete({ id: task.id });
    await runQueuedJobs(org);

    expect(sent(org, 'pms.housekeeping.inspection_due')).toEqual([
      expect.objectContaining({
        userIds: [ids.owner, ids.admin],
        title: `Room ${place.rooms[0]?.number} ready to inspect`,
      }),
    ]);
  });

  it('tells owners and admins about overdue cleaning nobody was given', async () => {
    const org = newOrg();
    const ids = team(org);
    const place = await hotel(clientAs(org), 1);

    await clientAs(org).housekeeping.create({
      roomId: place.rooms[0]?.id ?? '',
      type: 'deep_clean',
      dueAt: new Date(`${daysFromNow(1)}T09:00:00Z`),
    });

    at(1, '10:30');
    expect(await runJob(org, REMIND_JOB)).toBe(204);

    const overdue = sent(org, 'pms.reminder.cleaning_overdue');

    expect(overdue).toEqual([expect.objectContaining({ userIds: [ids.owner, ids.admin] })]);
    expect(inMongolian(overdue[0] ?? {})).toBe(
      `Цэвэрлэгээ хоцорлоо: ${place.rooms[0]?.number} өрөө`,
    );
  });

  it('still counts a guest due yesterday in the morning brief and the not-arrived reminder', async () => {
    const org = newOrg();

    team(org);

    const client = clientAs(org);
    const place = await hotel(client, 2);

    await client.reservation.create({ ...stayOf(place, 0, 3), guests: [guest], confirm: true });

    at(1, '07:05');
    expect(await runJob(org, REMIND_JOB)).toBe(204);
    at(1, '20:30');
    expect(await runJob(org, REMIND_JOB)).toBe(204);

    expect(sent(org, 'pms.reminder.today').map(({ title }) => title)).toEqual([
      'Test Hotel today: arrivals 1, departures 0',
    ]);
    expect(sent(org, 'pms.reminder.not_arrived')).toHaveLength(1);
  });

  it('warns again when a room type runs low a second time on the same night', async () => {
    const org = newOrg();

    team(org);

    const client = clientAs(org);
    const place = await hotel(client, 2);
    const book = () => client.reservation.create({ ...stayOf(place, 3, 4), guests: [guest] });
    const first = await book();

    await runQueuedJobs(org);
    await client.reservation.cancel({ id: first.id, reason: 'Changed plans' });
    await book();
    await runQueuedJobs(org);

    expect(sent(org, 'pms.availability.low')).toHaveLength(2);
  });
});
