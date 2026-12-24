import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS, ROLES_IMPORT_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { roleCutovers, roleImports, roles, staff } from '#/db/schema/staff.ts';
import { addMember } from '#/test/fake-team.ts';
import { ALL, clientAs, hotel, memberAs, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, serveApi } from '#/test/jobs.ts';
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

  return { org, owner, propertyId: places[0]?.property.id ?? '' };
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

    const { notifications } = await owner.settings.get({ propertyId });

    const picked = (rules: typeof notifications) =>
      rules.find((rule) => rule.notice === 'pms.reservation.created');

    await owner.settings.update({
      propertyId,
      notifications: notifications.map((rule) =>
        rule.notice === 'pms.reservation.created' ? { ...rule, roles: ['admin', 'member'] } : rule,
      ),
    });

    expect(await runJob(org, ROLES_IMPORT_JOB)).toBe(204);
    expect(await runJob(org, ROLES_IMPORT_JOB)).toBe(204);

    const [role] = (await owner.staff.list({})).items.filter((row) => row.userId === maid);

    expect(picked((await owner.settings.get({ propertyId })).notifications)).toMatchObject({
      roles: ['admin', role?.roleId],
      userIds: [late],
    });
  });
});
