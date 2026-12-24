import { and, eq, isNotNull } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { staff } from '#/db/schema/staff.ts';

const assignedProperty = async (tx: Tx, userId: string) => {
  const [row] = await tx
    .select({ propertyId: staff.propertyId })
    .from(staff)
    .where(and(eq(staff.userId, userId), isNotNull(staff.propertyId)));

  return row?.propertyId ?? null;
};

/** The organisation's one active property, or null when it has none or several. */
export const onlyProperty = async (tx: Tx) => {
  const [only, another] = await tx
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.status, 'active'))
    .limit(2);

  return only && !another ? only.id : null;
};

/**
 * The property a member works in: the one they were assigned, else the organisation's only
 * active property, so a one-property hotel needs no assignments.
 */
export const workplaceOf = async (tx: Tx, userId: string) =>
  (await assignedProperty(tx, userId)) ?? (await onlyProperty(tx));
