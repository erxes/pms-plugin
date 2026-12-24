import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { manifest, PERMISSIONS, ROLES_IMPORT_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { roleCutovers, roleImports, roles, staff } from '#/db/schema/staff.ts';
import { logger } from '#/runtime/logger.ts';
import { addMember, sentNotifications } from '#/test/fake-team.ts';
import { ALL, type Client, clientAs, hotel, memberAs, newOrg, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import { withPmsRights } from '../services/rights.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

const beforeCutover = new Date('2025-01-01T00:00:00Z');

const CLEANS = [PERMISSIONS.view, PERMISSIONS.housekeepingWork];

/** An organisation that used PMS, with `count` properties, before its roles moved from core. */
const migratedOrg = async (count = 1) => {
  const org = newOrg();
  const owner = clientAs(org, ALL, `owner-${org}`, 'owner');
  const places = [await hotel(owner, 1)];

  if (count > 1) places.push(await hotel(owner, 1));

  await withOrg(org, (tx) => tx.insert(roleCutovers).values({ orgId: org }));

  const [place] = places;

  if (!place) throw new Error('no property');

  return { org, owner, place, propertyId: place.property.id };
};

const NOTICE = 'pms.reservation.created';

const ruleIn = async (owner: Client, propertyId: string) =>
  (await owner.settings.get({ propertyId })).notifications.find((rule) => rule.notice === NOTICE);

const pickRoles = async (
  owner: Client,
  propertyId: string,
  picked: string[],
  userIds: string[] = [],
) => {
  const { notifications } = await owner.settings.get({ propertyId });

  await owner.settings.update({
    propertyId,
    notifications: notifications.map((rule) =>
      rule.notice === NOTICE ? { ...rule, roles: picked, userIds } : rule,
    ),
  });
};

const importedOf = (org: string, userId: string) =>
  withOrg(org, async (tx) => ({
    marked: (await tx.select().from(roleImports).where(eq(roleImports.userId, userId))).length,
    roles: (
      await tx
        .select({ name: roles.name, permissions: roles.permissions })
        .from(staff)
        .innerJoin(roles, eq(roles.id, staff.roleId))
        .where(eq(staff.userId, userId))
    ).map((role) => ({ ...role, permissions: role.permissions.toSorted() })),
  }));

describe('importing the rights members had before roles moved', () => {
  it('imports every member on deploy, before they sign in, and once', async () => {
    const { org, owner, propertyId } = await migratedOrg();
    const maid = `maid-${org}`;

    addMember(org, maid, 'member', true, CLEANS, beforeCutover);

    expect(await runJob(org, ROLES_IMPORT_JOB)).toBe(204);
    expect(await runJob(org, ROLES_IMPORT_JOB)).toBe(204);

    await expect(owner.member.assignable({ propertyId, work: 'housekeeping' })).resolves.toEqual({
      items: [expect.objectContaining({ id: maid })],
    });
    await expect(importedOf(org, maid)).resolves.toEqual({
      marked: 1,
      roles: [{ name: `Member ${maid} — шилжүүлсэн эрх`, permissions: CLEANS.toSorted() }],
    });
  });

  it('keeps the old rights of a member core does not list, and imports them once it does', async () => {
    const { org } = await migratedOrg();
    const member = memberAs(org, CLEANS, 'late');

    await expect(withPmsRights(member)).resolves.toMatchObject({ permissions: CLEANS });
    await expect(importedOf(org, 'late')).resolves.toEqual({ marked: 0, roles: [] });

    addMember(org, 'late', 'member', true, CLEANS, beforeCutover);

    await expect(withPmsRights(member)).resolves.toMatchObject({ permissions: CLEANS });
    await expect(importedOf(org, 'late')).resolves.toMatchObject({ marked: 1 });
  });

  it('leaves a member whose rights have no property to hold them to their old rights', async () => {
    const { org } = await migratedOrg(2);
    const desk = `desk-${org}`;

    addMember(org, desk, 'member', true, CLEANS, beforeCutover);

    expect(await runJob(org, ROLES_IMPORT_JOB)).toBe(204);

    await expect(importedOf(org, desk)).resolves.toEqual({ marked: 0, roles: [] });
    await expect(withPmsRights(memberAs(org, CLEANS, desk))).resolves.toMatchObject({
      permissions: CLEANS,
    });
  });

  it('moves a notice picked for a core role onto the PMS roles its members now hold', async () => {
    const { org, owner, propertyId } = await migratedOrg();
    const maid = `maid-${org}`;
    const late = `late-${org}`;

    addMember(org, maid, 'member', true, CLEANS, beforeCutover);
    // Made after the cutover with no PMS role: named on the rule instead.
    addMember(org, late);

    await pickRoles(owner, propertyId, ['admin', 'member']);

    expect(await runJob(org, ROLES_IMPORT_JOB)).toBe(204);
    expect(await runJob(org, ROLES_IMPORT_JOB)).toBe(204);

    const [role] = (await owner.staff.list({})).items.filter((row) => row.userId === maid);

    await expect(ruleIn(owner, propertyId)).resolves.toMatchObject({
      roles: ['admin', role?.roleId],
      userIds: [late],
    });
  });

  it('drops and logs a role that is deleted or held by nobody, and still moves the rest', async () => {
    const { org, owner, propertyId } = await migratedOrg();
    const maid = `maid-${org}`;

    addMember(org, maid, 'member', true, CLEANS, beforeCutover);

    const deleted = crypto.randomUUID();
    const logged = vi.spyOn(logger, 'info');

    // `r_empty` is a core role nobody holds.
    await pickRoles(owner, propertyId, [deleted, 'r_empty', 'member']);

    expect(await runJob(org, ROLES_IMPORT_JOB)).toBe(204);

    [deleted, 'r_empty'].forEach((role) => {
      expect(logged).toHaveBeenCalledWith(
        expect.objectContaining({ orgId: org, notice: NOTICE, role }),
        'Dropped a role that reaches nobody from a notification rule',
      );
    });

    const row = (await owner.staff.list({})).items.find((item) => item.userId === maid);

    expect((await ruleIn(owner, propertyId))?.roles).toEqual([row?.roleId]);
  });

  it('names the members a rule reached when their role is also held by others', async () => {
    const { org, owner, propertyId } = await migratedOrg();
    const role = await owner.role.create({ name: 'Цэвэрлэгч', permissions: CLEANS });

    addMember(org, 'maid', 'r_cleaner', true, CLEANS, beforeCutover);
    addMember(org, 'cook', 'r_kitchen', true, CLEANS, beforeCutover);
    await owner.staff.assign({ userId: 'maid', propertyId, roleId: role.id });
    await owner.staff.assign({ userId: 'cook', propertyId, roleId: role.id });
    await pickRoles(owner, propertyId, ['r_cleaner']);

    expect(await runJob(org, ROLES_IMPORT_JOB)).toBe(204);

    await expect(ruleIn(owner, propertyId)).resolves.toMatchObject({
      roles: [],
      userIds: ['maid'],
    });
  });

  it('keeps every member of a rule that reaches more than a hundred', async () => {
    const { org, owner, propertyId } = await migratedOrg();
    const people = Array.from({ length: 120 }, (_, index) => `new-${index}`);

    for (const id of people) addMember(org, id);

    await pickRoles(owner, propertyId, ['member']);

    expect(await runJob(org, ROLES_IMPORT_JOB)).toBe(204);

    expect((await ruleIn(owner, propertyId))?.userIds.toSorted()).toEqual(people.toSorted());
  });

  it('runs again every day, so an import that ran out of attempts is finished', () => {
    expect(manifest.jobs?.find((job) => job.name === ROLES_IMPORT_JOB)?.cron).toBeTruthy();
  });
});

describe('what an owner decides before the import', () => {
  it('keeps the role an owner gave, by the job and on the member’s next request', async () => {
    const { org, owner, propertyId } = await migratedOrg();
    const viewer = await owner.role.create({ name: 'Харагч', permissions: [PERMISSIONS.view] });

    addMember(org, 'clerk', 'member', true, CLEANS, beforeCutover);
    await owner.staff.assign({ userId: 'clerk', propertyId, roleId: viewer.id });

    expect(await runJob(org, ROLES_IMPORT_JOB)).toBe(204);

    await expect(withPmsRights(memberAs(org, CLEANS, 'clerk'))).resolves.toMatchObject({
      permissions: [PERMISSIONS.view],
    });
    await expect(importedOf(org, 'clerk')).resolves.toMatchObject({
      marked: 1,
      roles: [{ name: 'Харагч' }],
    });
  });

  it('keeps a member off PMS once an owner took them off, for their key too', async () => {
    const { org, owner } = await migratedOrg();

    addMember(org, 'clerk', 'member', true, CLEANS, beforeCutover);
    await owner.staff.unassign({ userId: 'clerk' });

    expect(await runJob(org, ROLES_IMPORT_JOB)).toBe(204);

    const member = memberAs(org, CLEANS, 'clerk');

    await expect(withPmsRights(member)).resolves.toMatchObject({ permissions: [] });
    await expect(withPmsRights({ ...member, agentKeyId: 'key-1' })).resolves.toMatchObject({
      permissions: [],
    });
  });

  it('lists who still works on old rights until an owner moves them or takes them off', async () => {
    const { org, owner, propertyId } = await migratedOrg(2);

    for (const id of ['clerk', 'maid', 'porter']) {
      addMember(org, id, 'member', true, CLEANS, beforeCutover);
    }

    addMember(org, 'boss', 'admin', true, [], beforeCutover);
    addMember(org, 'newcomer');
    addMember(org, 'stranger', 'member', true, [], beforeCutover);

    // The job settles all but the members whose rights have no property to hold them.
    await runJob(org, ROLES_IMPORT_JOB);

    const waiting = async () => (await owner.staff.list()).waiting.toSorted();

    await expect(waiting()).resolves.toEqual(['clerk', 'maid', 'porter']);

    await owner.staff.assign({ userId: 'clerk', propertyId });
    await owner.staff.unassign({ userId: 'maid' });
    await owner.staff.assign({ userId: 'porter', propertyId, roleId: null });

    await expect(waiting()).resolves.toEqual([]);
    await expect(withPmsRights(memberAs(org, CLEANS, 'porter'))).resolves.toMatchObject({
      permissions: [],
    });
  });

  it('gives a member an owner only moves their old rights in the new place', async () => {
    const { org, owner, propertyId } = await migratedOrg(2);

    addMember(org, 'clerk', 'member', true, CLEANS, beforeCutover);
    await owner.staff.assign({ userId: 'clerk', propertyId });

    const member = await withPmsRights(memberAs(org, [], 'clerk'));

    expect(member.permissions.toSorted()).toEqual(CLEANS.toSorted());
  });
});

describe('an agent key and its member', () => {
  it('gives the key of a member made after the cutover nothing they lack signed in', async () => {
    const { org } = await migratedOrg();

    addMember(org, 'hire', 'member', true, CLEANS);

    const member = memberAs(org, CLEANS, 'hire');

    await expect(withPmsRights({ ...member, agentKeyId: 'key-1' })).resolves.toMatchObject({
      permissions: [],
    });
    await expect(withPmsRights(member)).resolves.toMatchObject({ permissions: [] });
  });

  it('keeps old rights for both while the member can’t be imported', async () => {
    const { org } = await migratedOrg(2);

    addMember(org, 'desk', 'member', true, CLEANS, beforeCutover);

    const member = memberAs(org, CLEANS, 'desk');

    await expect(withPmsRights(member)).resolves.toMatchObject({ permissions: CLEANS });
    await expect(withPmsRights({ ...member, agentKeyId: 'key-1' })).resolves.toMatchObject({
      permissions: CLEANS,
    });
  });
});

describe('notices and work before the import', () => {
  it('reaches members named on a rule or by core’s role, and gives them work', async () => {
    const { org, owner, place, propertyId } = await migratedOrg();

    addMember(org, 'named', 'r_nightdesk', true, CLEANS, beforeCutover);
    addMember(org, 'maid', 'r_cleaner', true, CLEANS, beforeCutover);
    addMember(org, 'hire', 'r_cleaner', true, CLEANS);

    await pickRoles(owner, propertyId, ['r_cleaner'], ['named']);
    await owner.reservation.create(stayOf(place, 3, 4));
    await runQueuedJobs(org);

    expect(
      sentNotifications(org)
        .flatMap(({ userIds }) => userIds)
        .toSorted(),
    ).toEqual(['maid', 'named']);
    await expect(
      owner.member.assignable({ propertyId, work: 'housekeeping' }),
    ).resolves.toMatchObject({ items: [{ id: 'named' }, { id: 'maid' }] });
  });
});
