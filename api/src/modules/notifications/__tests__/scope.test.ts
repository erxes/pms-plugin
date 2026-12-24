import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { estate } from '#/test/estate.ts';
import { addMember, sentNotifications } from '#/test/fake-team.ts';
import { type Client, givePmsRole, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

const CREATED = 'pms.reservation.created';

/** The PMS role `givePmsRole` gives `userId`. */
const roleOf = (org: string, userId: string) => `test-role-${org}-${userId}`;

/** Sends a property's "new reservation" notice to the members of `roles`, or turns it off. */
const ruleFor = async (client: Client, propertyId: string, roles: string[], on = true) => {
  const { notifications } = await client.settings.get({ propertyId });

  await client.settings.update({
    propertyId,
    notifications: notifications.map((rule) =>
      rule.notice === CREATED ? { ...rule, on, roles, userIds: [] } : rule,
    ),
  });
};

const sent = (org: string) =>
  sentNotifications(org).filter((notification) => notification.kind === CREATED);

describe('notifications of a property', () => {
  it('a notification about A is not sent to B staff, and its link names A', async () => {
    const { org, owner, a, b } = await estate();

    addMember(org, a.staffId);
    addMember(org, b.staffId);
    addMember(org, 'nowhere');
    await ruleFor(owner, a.property.id, [roleOf(org, a.staffId), roleOf(org, b.staffId)]);

    const reservation = await owner.reservation.create(stayOf(a, 3, 5));

    await runQueuedJobs(org);

    expect(sent(org)).toEqual([
      expect.objectContaining({
        userIds: [a.staffId],
        link: `/pms/reservations/${reservation.id}?property=${a.property.id}`,
      }),
    ]);
  });

  it('reaches A staff picked among 600 other members core lists', async () => {
    const { org, owner, a } = await estate();

    for (let index = 0; index < 600; index += 1) addMember(org, `elsewhere-${index}`);
    addMember(org, a.staffId);
    await ruleFor(owner, a.property.id, [roleOf(org, a.staffId)]);
    await owner.reservation.create(stayOf(a, 3, 5));
    await runQueuedJobs(org);

    expect(sent(org).flatMap(({ userIds }) => userIds)).toEqual([a.staffId]);
  });

  it('a custom role with every-property access still gets notifications', async () => {
    const { org, owner, a } = await estate();

    addMember(org, 'roaming', 'member', true, [PERMISSIONS.propertyAll]);
    await givePmsRole(org, 'roaming', [PERMISSIONS.propertyAll]);
    await ruleFor(owner, a.property.id, [roleOf(org, 'roaming')]);
    await owner.reservation.create(stayOf(a, 3, 5));
    await runQueuedJobs(org);

    expect(sent(org).flatMap(({ userIds }) => userIds)).toEqual(['roaming']);
  });

  it("A's notification rules do not affect B", async () => {
    const { org, owner, a, b } = await estate();

    addMember(org, a.staffId);
    addMember(org, b.staffId);
    const both = [roleOf(org, a.staffId), roleOf(org, b.staffId)];

    await ruleFor(owner, a.property.id, both, false);
    await ruleFor(owner, b.property.id, both);

    await owner.reservation.create(stayOf(a, 3, 5));
    await owner.reservation.create(stayOf(b, 3, 5));

    await runQueuedJobs(org);
    expect(sent(org).flatMap(({ userIds }) => userIds)).toEqual([b.staffId]);
  });
});
