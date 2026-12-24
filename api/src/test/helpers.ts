import { randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { createRouterClient } from '@orpc/server';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import { PRESETS } from '#/manifest/roles.ts';
import { db, type Tx, withOrg } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { roles, staff } from '#/db/schema/staff.ts';
import { inOrder } from '#/lib/sequence.ts';
import { router } from '#/router.ts';

export const ALL: string[] = Object.values(PERMISSIONS);

/** The signed-in member core hands a procedure, as `clientAs` calls with it. */
export const memberAs = (
  orgId: string,
  permissions: string[] = ALL,
  userId = `user-${orgId}`,
  role = 'member',
): PluginMember => ({
  userId,
  orgId,
  role,
  permissions,
  can: (action) => permissions.includes(action),
  tier: 'pro',
  access: 'full',
  canChange: () => true,
  saas: false,
  bundles: [],
});

/** Core's roles whose rights are their token's (`services/rights.ts`). */
const KEEP_TOKEN = new Set(['owner', 'admin', 'plugin']);

/**
 * Where a member given `permissions` works: everywhere, where they were assigned, or the only
 * property; nowhere, with no row, when they hold no permission, or when the organisation has
 * several and they were not assigned.
 */
const workplaceOf = async (tx: Tx, userId: string, permissions: string[]) => {
  // A member given no permission has no PMS role.
  if (permissions.length === 0) return null;

  if (permissions.includes(PERMISSIONS.propertyAll)) return { propertyId: null };

  const [assigned] = await tx
    .select({ propertyId: staff.propertyId })
    .from(staff)
    .where(and(eq(staff.userId, userId), isNotNull(staff.propertyId)))
    .limit(1);

  if (assigned?.propertyId) return { propertyId: assigned.propertyId };

  const [only, another] = await tx
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.status, 'active'))
    .limit(2);

  // An organisation with no property yet: the row names none, as an unassigned one would.
  if (!only) return { propertyId: null };

  return another ? null : { propertyId: only.id };
};

/**
 * Gives a member a PMS role of exactly `permissions` and their staff row, written straight to
 * the tables (no audit entry or core event), so a test's member has the rights it names. A
 * member who works nowhere gets no row and so no rights.
 */
export const givePmsRole = (orgId: string, userId: string, permissions: string[]) =>
  withOrg(orgId, async (tx) => {
    const place = await workplaceOf(tx, userId, permissions);

    if (!place) {
      await tx.delete(staff).where(eq(staff.userId, userId));

      return;
    }

    const id = `test-role-${orgId}-${userId}`;
    const granted = permissions.filter((action) => action !== PERMISSIONS.propertyAll);
    const { propertyId } = place;

    await tx
      .insert(roles)
      .values({ id, orgId, name: `Test ${userId}`, permissions: granted })
      .onConflictDoUpdate({ target: roles.id, set: { permissions: granted } });

    // Upserted, not replaced, so a test's calls made at once don't collide on the member's row.
    await tx
      .delete(staff)
      .where(
        and(
          eq(staff.userId, userId),
          propertyId === null
            ? isNotNull(staff.propertyId)
            : sql`${staff.propertyId} is distinct from ${propertyId}`,
        ),
      );

    await tx
      .insert(staff)
      .values({ orgId, userId, roleId: id, propertyId })
      .onConflictDoUpdate({
        target: [staff.orgId, staff.userId, staff.propertyId],
        set: { roleId: id },
      });
  });

/** A client for the member, whose PMS role `givePmsRole` sets to `permissions` before each call. */
export const clientAs = (
  orgId: string,
  permissions: string[] = ALL,
  userId = `user-${orgId}`,
  role = 'member',
) => {
  const member = memberAs(orgId, permissions, userId, role);

  return createRouterClient(router, {
    context: async () => {
      if (!KEEP_TOKEN.has(role)) await givePmsRole(orgId, userId, permissions);

      return { member };
    },
  });
};

export type Client = ReturnType<typeof clientAs>;

/** The permissions of a preset role (`manifest/roles.ts`). */
export const roleOf = (key: string): string[] =>
  PRESETS.find((preset) => preset.key === key)?.permissions ?? [];

/** Every permission but `pms.property.all`: a member who works in one property. */
export const STAFF = ALL.filter((action) => action !== PERMISSIONS.propertyAll);

/**
 * A member with every permission but `pms.property.all`, assigned by an owner to `propertyId`
 * (to no property when null).
 */
export const staffIn = async (
  orgId: string,
  propertyId: string | null,
  userId = `staff-${randomUUID().slice(0, 8)}`,
) => {
  if (propertyId) {
    await clientAs(orgId, ALL, `owner-${orgId}`, 'owner').staff.assign({ userId, propertyId });
  }

  // Given now too, for a test that calls a procedure as this member without the client.
  await givePmsRole(orgId, userId, STAFF);

  return clientAs(orgId, STAFF, userId);
};

export const newOrg = () => `org-${randomUUID().slice(0, 8)}`;

export const eventsOf = async (orgId: string) => {
  const { rows } = await db.execute<{
    org_id: string;
    type: string;
    payload: Record<string, unknown>;
    subject_type: string | null;
    subject_id: string | null;
    summary: string | null;
    link: string | null;
    entity_type: string | null;
    entity_id: string | null;
  }>(
    sql`select org_id, type, payload, subject_type, subject_id, summary, link, entity_type, entity_id from test_core_events order by id`,
  );

  return rows.filter((row) => row.org_id === orgId);
};

export const auditOf = async (orgId: string) => {
  const { rows } = await db.execute<{ org_id: string; action: string; target_id: string }>(
    sql`select org_id, action, target_id from test_core_audit order by id`,
  );

  return rows.filter((row) => row.org_id === orgId);
};

/** Each audit entry with its target type and changes, for tests that pin what was recorded. */
export const auditEntriesOf = async (orgId: string) => {
  const { rows } = await db.execute<{
    org_id: string;
    action: string;
    target_type: string | null;
    target_id: string;
    changes: Record<string, unknown> | null;
  }>(sql`select org_id, action, target_type, target_id, changes from test_core_audit order by id`);

  return rows
    .filter((row) => row.org_id === orgId)
    .map(({ action, target_type, target_id, changes }) => ({
      action,
      targetType: target_type,
      targetId: target_id,
      changes,
    }));
};

export const daysFromNow = (days: number) => {
  const date = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
};

export const letHoldsRunOut = (orgId: string) =>
  withOrg(orgId, async (tx) => {
    await tx.execute(sql`update pms_holds set expires_at = now() - interval '1 minute'`);
    await tx.execute(
      sql`update pms_reservations set held_until = now() - interval '1 minute' where held_until is not null`,
    );
  });

export const NIGHT = 100_000;

export const hotel = async (client: Client, roomCount = 2) => {
  const property = await client.property.create({
    code: `H${randomUUID().slice(0, 6)}`,
    name: 'Test Hotel',
    timezone: 'UTC',
    currency: 'MNT',
  });

  const roomType = await client.roomType.create({
    propertyId: property.id,
    code: 'STD',
    name: 'Standard',
  });

  const rooms: Awaited<ReturnType<Client['room']['create']>>[] = [];

  await inOrder(Array.from({ length: roomCount }), async (_, index) => {
    rooms.push(
      await client.room.create({
        propertyId: property.id,
        roomTypeId: roomType.id,
        number: `${101 + index}`,
      }),
    );
  });

  const plan = await client.ratePlan.create({
    propertyId: property.id,
    code: 'BAR',
    name: 'Best available',
  });

  await client.rate.create({ ratePlanId: plan.id, roomTypeId: roomType.id, amount: NIGHT });
  await client.ratePlan.setStatus({ id: plan.id, status: 'active' });

  return { property, roomType, rooms, plan };
};

export type Hotel = Awaited<ReturnType<typeof hotel>>;

export const stayOf = (place: Hotel, checkIn: number, checkOut: number) => ({
  propertyId: place.property.id,
  roomTypeId: place.roomType.id,
  ratePlanId: place.plan.id,
  checkIn: daysFromNow(checkIn),
  checkOut: daysFromNow(checkOut),
});

export const guest = { firstName: 'Bat', lastName: 'Bold' };
