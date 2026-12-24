import type { PluginMember } from '@erxes/plugin-sdk';
import { eq, sql } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { roles, staff } from '#/db/schema/staff.ts';
import { PRESETS } from '#/manifest/roles.ts';
import { logger } from '#/runtime/logger.ts';
import { isManager } from '../rules/roles.ts';
import { awaitsImport, coreUserOf, importRights, withCheckPay } from './legacy.ts';

/** Core's role of a plugin calling another plugin: it acts by what its token grants. */
const PLUGIN_ROLE = 'plugin';

/** Core's role on the token of an organisation's API key, which acts for no member. */
const ORG_KEY_ROLE = 'api_key';

/**
 * Where the member's rights come from: their token, for core's owners and admins, a plugin and
 * an organisation's key; their token within their PMS role, for an agent acting for a member by
 * an API key (`agentKeyId`); else their PMS role alone, never core's role.
 */
const sourceOf = (member: PluginMember) => {
  if (isManager(member.role) || member.role === PLUGIN_ROLE) return 'token';

  if (member.agentKeyId !== undefined) return 'agent';

  return member.role === ORG_KEY_ROLE ? 'token' : 'role';
};

/** The member with these rights in place of their token's. */
const holding = (member: PluginMember, permissions: string[]): PluginMember => ({
  ...member,
  permissions,
  can: (action) => permissions.includes(action),
});

const seeded = new Set<string>();

/**
 * Seeds the organisation's preset roles once a process, and keeps them as `manifest/roles.ts`
 * has them. Counted seeded only once its transaction commits.
 */
const ensurePresets = async (orgId: string) => {
  if (seeded.has(orgId)) return;

  await withOrg(orgId, (tx) =>
    tx
      .insert(roles)
      .values(
        PRESETS.map((preset) => ({
          orgId,
          presetKey: preset.key,
          name: preset.name,
          description: preset.description,
          permissions: preset.permissions,
        })),
      )
      .onConflictDoUpdate({
        target: [roles.orgId, roles.presetKey],
        set: {
          name: sql`excluded.name`,
          description: sql`excluded.description`,
          permissions: sql`excluded.permissions`,
        },
      }),
  );

  seeded.add(orgId);
};

/** The member's staff row (one at most) and their role's actions; none when they have no row. */
const staffRights = async (tx: Tx, userId: string) => {
  const [row] = await tx
    .select({ roleId: staff.roleId, propertyId: staff.propertyId, permissions: roles.permissions })
    .from(staff)
    .leftJoin(roles, eq(roles.id, staff.roleId))
    .where(eq(staff.userId, userId));

  return row;
};

/**
 * What the member may do in PMS: their role's actions, and `pms.property.all` when their staff
 * row names no property. A member without a role may do nothing.
 */
const rightsOf = (row: Awaited<ReturnType<typeof staffRights>>) => {
  if (!row?.permissions) return [];

  const actions = row.permissions.filter((action) => action !== PERMISSIONS.propertyAll);

  return row.propertyId === null ? [...actions, PERMISSIONS.propertyAll] : actions;
};

/**
 * Imports the old rights of a member core made before roles moved, on a request, when the
 * deploy's job has not yet (`legacy.ts`). False while they are not imported: core does not list
 * them, cannot be reached, or their rights have no place yet.
 */
const importOnRequest = async ({ orgId, userId, agentKeyId, permissions }: PluginMember) => {
  try {
    const user = await coreUserOf(orgId, userId);
    // An agent's token holds only what its key allows, not all the member's old rights.
    const granted = agentKeyId === undefined ? permissions : null;

    return user ? await importRights(orgId, userId, granted, user) : false;
  } catch (error) {
    logger.warn(
      { err: error, orgId, userId },
      'PMS role import failed: the member keeps their old rights until it succeeds',
    );

    return false;
  }
};

/**
 * What the member may do in PMS, whether they or an agent with their key ask: their PMS role's
 * actions, or null while their old rights wait to be imported, when core's role still counts.
 */
const heldBy = async (member: PluginMember) => {
  const { row, pending } = await withOrg(member.orgId, async (tx) => {
    const first = await staffRights(tx, member.userId);

    return { row: first, pending: !first?.roleId && (await awaitsImport(tx, member.userId)) };
  });

  if (!pending) return rightsOf(row);

  if (!(await importOnRequest(member))) return null;

  return rightsOf(await withOrg(member.orgId, (tx) => staffRights(tx, member.userId)));
};

/**
 * The member a procedure runs for, with the rights PMS gives them (`sourceOf`). Their token's
 * rights stay, as before roles moved, while `heldBy` waits for the import. Presets are seeded
 * first, so an owner listing roles sees them too.
 */
export const withPmsRights = async (member: PluginMember): Promise<PluginMember> => {
  await ensurePresets(member.orgId);

  const source = sourceOf(member);

  if (source === 'token') {
    // A key keeps the rights stored when it was made, some before `pms.check.pay` was one.
    return member.role === ORG_KEY_ROLE
      ? holding(member, withCheckPay(member.permissions))
      : member;
  }

  // An agent acting for an owner or an admin: core's token names the key's role, not theirs.
  if (
    source === 'agent' &&
    isManager((await coreUserOf(member.orgId, member.userId))?.role ?? '')
  ) {
    return member;
  }

  const held = await heldBy(member);

  if (!held) return member;

  const permissions =
    source === 'agent' ? member.permissions.filter((action) => held.includes(action)) : held;

  return holding(member, permissions);
};
