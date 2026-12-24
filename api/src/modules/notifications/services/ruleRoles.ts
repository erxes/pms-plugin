import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { propertySettings, settings } from '#/db/schema/property.ts';
import { roles, staff } from '#/db/schema/staff.ts';
import { inOrder } from '#/lib/sequence.ts';
import { isManager } from '#/modules/access/rules/roles.ts';
import { everyone } from '#/modules/access/services/legacy.ts';
import { NoticeRule } from '../rules/notices.ts';

/** What a core role's members now hold: their PMS roles, and who has none yet. */
interface Moved {
  roleIds: string[];
  userIds: string[];
}

/** The members core gives `key`, as the PMS roles they hold and, for the rest, themselves. */
const movedOf = async (orgId: string, key: string): Promise<Moved> => {
  const userIds = (await everyone(orgId, { role: key })).map((user) => user.id);

  if (!userIds.length) return { roleIds: [], userIds: [] };

  const held = await withOrg(orgId, (tx) =>
    tx
      .select({ userId: staff.userId, roleId: staff.roleId })
      .from(staff)
      .where(and(inArray(staff.userId, userIds), isNotNull(staff.roleId))),
  );

  const holders = new Set(held.map((row) => row.userId));

  return {
    roleIds: [...new Set(held.flatMap((row) => (row.roleId ? [row.roleId] : [])))],
    userIds: userIds.filter((id) => !holders.has(id)),
  };
};

/** The rule with each core role key it names replaced by what `moved` holds for it. */
const ruleMoved = (rule: NoticeRule, moved: Map<string, Moved>): NoticeRule => {
  const kept = rule.roles.filter((role) => !moved.has(role));
  const from = rule.roles.flatMap((role) => moved.get(role) ?? []);

  return {
    ...rule,
    roles: [...new Set([...kept, ...from.flatMap((each) => each.roleIds)])].slice(0, 100),
    userIds: [...new Set([...rule.userIds, ...from.flatMap((each) => each.userIds)])].slice(0, 100),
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

        return rule.success ? ruleMoved(rule.data, moved) : row;
      });

      await tx.update(table).set({ notifications }).where(eq(table.id, id));
    });
  });

  return changed.length;
};
