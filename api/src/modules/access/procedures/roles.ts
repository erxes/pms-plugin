import { asc, count, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { roles, staff } from '#/db/schema/staff.ts';
import { fail, found } from '#/lib/errors.ts';
import { changesSomething, Id, Name, NOTHING_TO_CHANGE, Text } from '#/lib/validation.ts';
import { reads, writes } from '#/orpc.ts';
import { acrossProperties } from '../scope.ts';
import { assertGrantable, assertMayAdd, assertNotOwnRole } from '../services/grants.ts';

/** Every PMS action a role may grant: all but where a member works, which is their staff row's. */
const ACTIONS = Object.values(PERMISSIONS).filter((action) => action !== PERMISSIONS.propertyAll);

type Action = (typeof ACTIONS)[number];

const isAction = (value: string): value is Action => ACTIONS.some((action) => action === value);

const Role = z.object({
  id: z.string(),
  presetKey: z.string().nullable(),
  name: z.string(),
  description: z.string(),
  // An action PMS no longer has is left out.
  permissions: z.array(z.string()).transform((actions) => actions.filter(isAction)),
});

// Each action is checked here, so callers may send any string; one PMS doesn't grant is refused.
const Granted = z
  .array(z.string().pipe(z.enum(ACTIONS)))
  .max(200)
  .transform((actions) => [...new Set(actions)].toSorted());

const COLUMNS = {
  id: roles.id,
  presetKey: roles.presetKey,
  name: roles.name,
  description: roles.description,
  permissions: roles.permissions,
};

/**
 * The hotel's own role `id`, locked, and what it grants: `NOT_FOUND` when there is none,
 * `PRESET_ROLE` for a preset.
 */
const ownRole = async (tx: Tx, id: string) => {
  const role = found(
    (
      await tx
        .select({ presetKey: roles.presetKey, permissions: roles.permissions })
        .from(roles)
        .where(eq(roles.id, id))
        .for('update')
    )[0],
    'role',
  );

  if (role.presetKey !== null) {
    throw fail('PRESET_ROLE', 'A preset role is copied, not changed');
  }

  return role;
};

// Roles are the organisation's, set by a member who works in every property.
const list = reads(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({ summary: 'List the PMS roles: the presets and the organisation’s own' })
  .output(z.object({ items: z.array(Role) }))
  .handler(async ({ context: { tx } }) => ({
    items: await tx.select(COLUMNS).from(roles).orderBy(asc(roles.name)),
  }));

const create = writes(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({ summary: 'Add a PMS role of the organisation’s own, such as a copy of a preset' })
  .input(z.object({ name: Name, description: Text.default(''), permissions: Granted }))
  .output(Role)
  .handler(async ({ input, context: { member, tx } }) => {
    assertGrantable(member, input.permissions);

    const [role] = await tx
      .insert(roles)
      .values({ orgId: member.orgId, ...input })
      .returning(COLUMNS);

    const created = found(role, 'role');

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.role.created',
      targetType: 'settings',
      targetId: created.id,
      targetLabel: created.name,
      changes: input,
    });

    return created;
  });

const update = writes(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({ summary: 'Change a PMS role of the organisation’s own; a preset is refused' })
  .input(
    z
      .object({
        id: Id,
        name: Name.optional(),
        description: Text.optional(),
        permissions: Granted.optional(),
      })
      .refine(changesSomething('id'), NOTHING_TO_CHANGE),
  )
  .output(Role)
  .handler(async ({ input: { id, ...changes }, context: { member, tx } }) => {
    const before = await ownRole(tx, id);

    await assertNotOwnRole(tx, member, id);

    // What the role already grants may stay; only what is added must be the member's to give.
    await assertMayAdd(
      tx,
      member,
      id,
      (changes.permissions ?? []).filter((action) => !before.permissions.includes(action)),
    );

    const [role] = await tx
      .update(roles)
      .set({ ...changes, updatedAt: new Date() })
      .where(eq(roles.id, id))
      .returning(COLUMNS);

    const updated = found(role, 'role');

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.role.updated',
      targetType: 'settings',
      targetId: id,
      targetLabel: updated.name,
      changes,
    });

    return updated;
  });

const remove = writes(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({
    summary: 'Delete a PMS role of the organisation’s own; refused while a member holds it',
  })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input: { id }, context: { member, tx } }) => {
    await ownRole(tx, id);

    const [holders] = await tx.select({ staff: count() }).from(staff).where(eq(staff.roleId, id));

    if (holders?.staff) {
      throw fail('ROLE_IN_USE', 'Members hold this role', { staff: holders.staff });
    }

    await tx.delete(roles).where(eq(roles.id, id));

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.role.removed',
      targetType: 'settings',
      targetId: id,
    });

    return { id };
  });

export const roleProcedures = { list, create, update, remove };
