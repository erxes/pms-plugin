import { RoleKey } from '@erxes/core-contract';
import { eq } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { propertySettings, settings } from '#/db/schema/property.ts';
import { roles, staff } from '#/db/schema/staff.ts';
import { inOrder } from '#/lib/sequence.ts';
import { isManager } from '#/modules/access/rules/roles.ts';
import { everyone } from '#/modules/access/services/legacy.ts';
import { logger } from '#/runtime/logger.ts';
import { NoticeRule, RULE_MAX } from '../rules/notices.ts';

/** What a core role's members now hold: PMS roles only they hold, and the members to name. */
interface Moved {
  roleIds: string[];
  userIds: string[];
}

/**
 * The members core gives `key`, as the PMS roles that hold only them, else by name: a role others
 * hold too would send them the notice. A key core has no form for (a PMS role deleted since)
 * or with no members reaches nobody, and is dropped.
 */
const movedOf = async (orgId: string, key: string): Promise<Moved> => {
  if (!RoleKey.safeParse(key).success) return { roleIds: [], userIds: [] };

  const members = new Set((await everyone(orgId, { role: key })).map((user) => user.id));

  if (!members.size) return { roleIds: [], userIds: [] };

  const held = await withOrg(orgId, (tx) =>
    tx.select({ userId: staff.userId, roleId: staff.roleId }).from(staff),
  );

  const shared = new Set(held.filter((row) => !members.has(row.userId)).map((row) => row.roleId));
  const covered = held.filter((row) => members.has(row.userId) && !shared.has(row.roleId));
  const roleIds = covered.flatMap((row) => (row.roleId ? [row.roleId] : []));
  const byRole = new Set(covered.filter((row) => row.roleId).map((row) => row.userId));

  return {
    roleIds: [...new Set(roleIds)],
    userIds: [...members].filter((userId) => !byRole.has(userId)),
  };
};

/** The rule with each core role key it names replaced by what `moved` holds for it. */
const ruleMoved = (
  rule: NoticeRule,
  moved: Map<string, Moved>,
  at: { orgId: string; settingsId: string },
): NoticeRule => {
  const from = rule.roles.flatMap((role) => moved.get(role) ?? []);

  rule.roles.forEach((role) => {
    const to = moved.get(role);

    if (to && !to.roleIds.length && !to.userIds.length) {
      logger.info(
        { ...at, notice: rule.notice, role },
        'Dropped a role that reaches nobody from a notification rule',
      );
    }
  });

  const named = {
    roles: [
      ...new Set([
        ...rule.roles.filter((role) => !moved.has(role)),
        ...from.flatMap((each) => each.roleIds),
      ]),
    ],
    userIds: [...new Set([...rule.userIds, ...from.flatMap((each) => each.userIds)])],
  };

  if (named.roles.length > RULE_MAX || named.userIds.length > RULE_MAX) {
    logger.warn(
      {
        ...at,
        notice: rule.notice,
        roles: named.roles.length,
        members: named.userIds.length,
        kept: RULE_MAX,
      },
      'A notification rule names more than core notifies at once: the rest were left out',
    );
  }

  return {
    ...rule,
    roles: named.roles.slice(0, RULE_MAX),
    userIds: named.userIds.slice(0, RULE_MAX),
  };
};

/**
 * Moves each notification rule that names a core role (`member`, a custom `r_<id>`) onto the PMS
 * roles its members hold, and names the members who hold none, so nobody stops getting a notice
 * when roles move from core. Core's `owner` and `admin` stay: they hold every PMS right. Runs in
 * the roles import job, after the members' rights; a rule moved before is left. How many
 * settings it changed.
 */
export const moveRuleRoles = async (orgId: string) => {
  const known = await withOrg(orgId, async (tx) => ({
    roleIds: new Set((await tx.select({ id: roles.id }).from(roles)).map((row) => row.id)),
    saved: [
      ...(
        await tx.select({ id: settings.id, notifications: settings.notifications }).from(settings)
      ).map((row) => ({ ...row, of: 'organisation' as const })),
      ...(
        await tx
          .select({ id: propertySettings.id, notifications: propertySettings.notifications })
          .from(propertySettings)
      ).map((row) => ({ ...row, of: 'property' as const })),
    ],
  }));

  const parsed = known.saved.map((saved) => ({
    ...saved,
    rows: saved.notifications.map((row) => ({ row, rule: NoticeRule.safeParse(row) })),
  }));

  const keys = [
    ...new Set(
      parsed.flatMap((saved) =>
        saved.rows.flatMap(({ rule }) => (rule.success ? rule.data.roles : [])),
      ),
    ),
  ].filter((key) => !isManager(key) && !known.roleIds.has(key));

  if (!keys.length) return 0;

  const moved = new Map<string, Moved>();

  await inOrder(keys, async (key) => {
    moved.set(key, await movedOf(orgId, key));
  });

  const changed = parsed.filter((saved) =>
    saved.rows.some(({ rule }) => rule.success && rule.data.roles.some((role) => moved.has(role))),
  );

  // Read again under a lock, so a rule saved while core was asked is moved, not overwritten.
  await withOrg(orgId, async (tx) => {
    await inOrder(changed, async ({ of, id }) => {
      const table = of === 'organisation' ? settings : propertySettings;

      const [fresh] = await tx
        .select({ notifications: table.notifications })
        .from(table)
        .where(eq(table.id, id))
        .for('update');

      const notifications = (fresh?.notifications ?? []).map((row) => {
        const rule = NoticeRule.safeParse(row);

        return rule.success ? ruleMoved(rule.data, moved, { orgId, settingsId: id }) : row;
      });

      await tx.update(table).set({ notifications }).where(eq(table.id, id));
    });
  });

  return changed.length;
};
