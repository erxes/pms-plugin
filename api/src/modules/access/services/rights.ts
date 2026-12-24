import type { PluginMember } from '@erxes/plugin-sdk';
import { eq, sql } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { roles, staff } from '#/db/schema/staff.ts';
import { PRESETS } from '#/manifest/roles.ts';
import { MANAGERS } from '../rules/roles.ts';
import { awaitsImport, coreUserOf, importRights } from './legacy.ts';

/** Core's role of a plugin calling another plugin: it acts by what its token grants. */
const PLUGIN_ROLE = 'plugin';

/**
 * Whose rights are their token's: core's owners and admins, a plugin, and an agent acting for a
 * member by an API key (its token holds what both the key and the member allow). Everyone else
 * gets their rights from their PMS role, never from core's role.
 */
const keepsToken = (member: PluginMember) =>
  MANAGERS.some((manager) => manager === member.role) ||
  member.role === PLUGIN_ROLE ||
  member.agentKeyId !== undefined;

const seeded = new Set<string>();

/** Seeds the organisation's preset roles, and keeps them as `manifest/roles.ts` has them. */
export const ensurePresets = async (tx: Tx, orgId: string) => {
  if (seeded.has(orgId)) return;

  await tx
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
    });

  seeded.add(orgId);
};

/** The member's staff row and their role's actions; none when they have no row. */
const staffRights = async (tx: Tx, userId: string) => {
  const [row] = await tx
    .select({ roleId: staff.roleId, propertyId: staff.propertyId, permissions: roles.permissions })
    .from(staff)
    .leftJoin(roles, eq(roles.id, staff.roleId))
    .where(eq(staff.userId, userId))
    .limit(1);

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
 * The member a procedure runs for, with the rights PMS gives them (`keepsToken` for who keeps
 * their token's). A member core made before roles moved has theirs imported on this, their first
 * request (`legacy.ts`).
 */
export const withPmsRights = async (member: PluginMember): Promise<PluginMember> => {
  if (keepsToken(member)) return member;

  const first = await withOrg(member.orgId, async (tx) => {
    await ensurePresets(tx, member.orgId);

    const row = await staffRights(tx, member.userId);

    return { row, pending: !row?.roleId && (await awaitsImport(tx, member.userId)) };
  });

  let { row } = first;

  if (first.pending) {
    await importRights(member, await coreUserOf(member.orgId, member.userId));
    row = await withOrg(member.orgId, (tx) => staffRights(tx, member.userId));
  }

  const permissions = rightsOf(row);

  return { ...member, permissions, can: (action) => permissions.includes(action) };
};
