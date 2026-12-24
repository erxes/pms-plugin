import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { roleCutovers, roles, staff } from '#/db/schema/staff.ts';
import { addMember } from '#/test/fake-team.ts';
import { ALL, clientAs, hotel, memberAs, newOrg, roleOf } from '#/test/helpers.ts';
import { withPmsRights } from '../services/rights.ts';

const PRESET_NAMES = [
  'Гал тогоо',
  'Засвар',
  'Кассчин (POS)',
  'Менежер',
  'Нягтлан',
  'Ресепшн',
  'Өрөө цэвэрлэгээ',
];

const rolesOf = (orgId: string) =>
  withOrg(orgId, (tx) =>
    tx
      .select({ name: roles.name, presetKey: roles.presetKey, permissions: roles.permissions })
      .from(roles)
      .orderBy(asc(roles.name)),
  );

/** An organisation that used PMS before its roles moved from core. */
const migratedOrg = async () => {
  const org = newOrg();
  const place = await hotel(clientAs(org, ALL, `owner-${org}`, 'owner'), 1);

  await withOrg(org, (tx) => tx.insert(roleCutovers).values({ orgId: org }));

  return { org, place };
};

const beforeCutover = new Date('2025-01-01T00:00:00Z');

describe('PMS roles', () => {
  it('gives a new organisation the seven preset roles', async () => {
    const org = newOrg();

    await withPmsRights(memberAs(org, [], `desk-${org}`));

    const seeded = await rolesOf(org);

    expect(seeded.map(({ name }) => name).toSorted()).toEqual(PRESET_NAMES.toSorted());
    expect(seeded.find(({ presetKey }) => presetKey === 'cashier')?.permissions).toEqual([
      'pms.check.view',
      'pms.check.work',
      'pms.check.pay',
      'pms.table_booking.view',
      'pms.shift.work',
    ]);
  });

  it('gives a member of a new organisation no PMS rights until they have a role', async () => {
    const org = newOrg();
    const member = await withPmsRights(memberAs(org, roleOf('manager'), `desk-${org}`));

    expect(member.permissions).toEqual([]);
    expect(member.can(PERMISSIONS.view)).toBe(false);
  });

  it('keeps the token of core’s owners and admins', async () => {
    const org = newOrg();
    const owner = memberAs(org, [PERMISSIONS.view], `owner-${org}`, 'owner');

    await expect(withPmsRights(owner)).resolves.toBe(owner);
  });

  it('keeps a migrated member’s rights exactly, read from their token once', async () => {
    const { org } = await migratedOrg();
    const userId = `desk-${org}`;
    const before = roleOf('front_desk');

    addMember(org, userId, 'desk', true, before, beforeCutover);

    const first = await withPmsRights(memberAs(org, before, userId));

    expect(first.permissions.toSorted()).toEqual(before.toSorted());

    // Core's role changes afterwards: PMS no longer reads it for this member.
    const later = await withPmsRights(memberAs(org, roleOf('manager'), userId));

    expect(later.permissions.toSorted()).toEqual(before.toSorted());

    const custom = (await rolesOf(org)).filter(({ presetKey }) => presetKey === null);

    expect(custom.map(({ name, permissions }) => [name, permissions.toSorted()])).toEqual([
      [`Member ${userId} — шилжүүлсэн эрх`, before.toSorted()],
    ]);
  });

  it('keeps a migrated member who saw every property in every property', async () => {
    const { org } = await migratedOrg();
    const userId = `gm-${org}`;
    const before = [PERMISSIONS.view, PERMISSIONS.propertyAll, PERMISSIONS.reportView];

    addMember(org, userId, 'gm', true, before, beforeCutover);

    const member = await withPmsRights(memberAs(org, before, userId));

    expect(member.permissions.toSorted()).toEqual(before.toSorted());
    expect(
      await withOrg(org, (tx) =>
        tx.select({ propertyId: staff.propertyId }).from(staff).where(eq(staff.userId, userId)),
      ),
    ).toEqual([{ propertyId: null }]);
  });

  it('imports nothing for a member core made after the cutover', async () => {
    const { org } = await migratedOrg();
    const userId = `new-${org}`;

    addMember(org, userId, 'desk', true, roleOf('front_desk'));

    const member = await withPmsRights(memberAs(org, roleOf('front_desk'), userId));

    expect(member.permissions).toEqual([]);
  });
});
