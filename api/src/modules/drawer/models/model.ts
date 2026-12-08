import { and, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { drawerMovements, drawerShifts } from '#/db/schema/drawer.ts';
import type { Actor } from '#/lib/actors.ts';
import { found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { lockDrawer } from '../services/ledger.ts';

const {
  orgId: _org,
  requestId: _request,
  submitRevision: _submit,
  acceptRevision: _accept,
  createdAt: _created,
  updatedAt: _updated,
  ...shiftColumns
} = getTableColumns(drawerShifts);

const {
  orgId: _movementOrg,
  requestId: _movementRequest,
  updatedAt: _movementUpdated,
  ...movementColumns
} = getTableColumns(drawerMovements);

export { movementColumns, shiftColumns };

export const DrawerRow = createSelectSchema(drawerShifts).omit({
  orgId: true,
  requestId: true,
  submitRevision: true,
  acceptRevision: true,
  createdAt: true,
  updatedAt: true,
});

export const DrawerMovement = createSelectSchema(drawerMovements).omit({
  orgId: true,
  requestId: true,
  updatedAt: true,
});

export const DrawerId = DrawerRow.pick({ id: true });
export const CashCount = z.int().nonnegative();
export const ShiftRef = z.object({ propertyId: Id, shiftId: Id });

/** Look up the named shift in the member's property, including a signed shift on a retry. */
export const lockShift = async (tx: Tx, member: Actor, target: z.infer<typeof ShiftRef>) => {
  await lockDrawer(tx, member.orgId, target.propertyId);

  const [shift] = await tx
    .select()
    .from(drawerShifts)
    .where(
      and(eq(drawerShifts.propertyId, target.propertyId), eq(drawerShifts.id, target.shiftId)),
    );

  return found(shift, 'drawer_shift');
};

type Opening = Pick<
  typeof drawerShifts.$inferInsert,
  'propertyId' | 'openingCash' | 'openedAt' | 'requestId' | 'previousShiftId'
>;

export const startShift = async (tx: Tx, member: Actor, opening: Opening) => {
  const [shift] = await tx
    .insert(drawerShifts)
    .values({
      ...opening,
      orgId: member.orgId,
      holderId: member.userId,
      balance: opening.openingCash,
    })
    .returning({ id: drawerShifts.id });

  return found(shift, 'drawer_shift');
};
