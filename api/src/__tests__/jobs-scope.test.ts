import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { DAY_CLOSE_JOB, REMIND_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { estate } from '#/test/estate.ts';
import { sentToGuests } from '#/test/fake-team.ts';
import { type Client, daysFromNow, guest, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, serveApi } from '#/test/jobs.ts';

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

const at = (day: string, time: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${day}T${time}:00Z`));
};

/** Removes the organisation's workspace settings row, which no job may need. */
const dropWorkspaceSettings = (org: string) =>
  withOrg(org, (tx) => tx.execute(sql`delete from pms_settings`));

const arrivingOn = async (client: Client, propertyId: string) => {
  const { guestMessages } = await client.settings.get({ propertyId });

  await client.settings.update({
    propertyId,
    guestMessages: guestMessages.map((rule) =>
      rule.message === 'pms.guest.arriving' ? { ...rule, on: true } : rule,
    ),
  });
};

const closedDays = (client: Client, propertyId: string) =>
  client.day.list({ propertyId, from: daysFromNow(-30), to: daysFromNow(0) });

describe('scheduled jobs of each property', () => {
  it('the remind job uses each property’s guest messages', async () => {
    const { org, owner, a, b } = await estate();

    await arrivingOn(owner, a.property.id);

    const inA = await owner.reservation.create({
      ...stayOf(a, 1, 2),
      guests: [guest],
      confirm: true,
    });

    await owner.reservation.create({ ...stayOf(b, 1, 2), guests: [guest], confirm: true });
    await dropWorkspaceSettings(org);

    at(daysFromNow(0), '12:00');
    expect(await runJob(org, REMIND_JOB)).toBe(204);

    expect(sentToGuests(org).map(({ entityId }) => entityId)).toEqual([inA.id]);
  });

  it('the day_close job closes each property at its own dayClosesAt', async () => {
    const { org, owner, a, b } = await estate();
    const today = daysFromNow(0);
    const yesterday = daysFromNow(-1);

    await owner.settings.update({ propertyId: a.property.id, dayClosesAt: '00:00' });
    await owner.settings.update({ propertyId: b.property.id, dayClosesAt: '08:00' });
    await dropWorkspaceSettings(org);

    at(today, '05:00');
    expect(await runJob(org, DAY_CLOSE_JOB)).toBe(204);
    expect((await closedDays(owner, a.property.id)).days[0]?.day).toBe(yesterday);
    expect((await closedDays(owner, b.property.id)).days[0]?.day).not.toBe(yesterday);

    at(today, '09:00');
    expect(await runJob(org, DAY_CLOSE_JOB)).toBe(204);
    expect((await closedDays(owner, b.property.id)).days[0]?.day).toBe(yesterday);
  });
});
