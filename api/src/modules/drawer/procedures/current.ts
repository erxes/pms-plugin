import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { drawerShifts, drawerMovements } from '#/db/schema/drawer.ts';
import { Id } from '#/lib/validation.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { readsCore } from '#/orpc.ts';
import { DrawerMovement, DrawerRow, shiftColumns, movementColumns } from '../models/model.ts';
import { currentShift, lockDrawer } from '../services/ledger.ts';
import { DrawerMember, drawerMembers, shiftSigners } from '../services/members.ts';

const PREVIEW_LIMIT = 20;

const stateOf = async (tx: Tx, member: PluginMember, propertyId: string) => {
  // Read the count, movements and previous handover at the same revision.
  await lockDrawer(tx, member.orgId, propertyId);
  const shift = await currentShift(tx, propertyId);

  const [previous] = shift?.previousShiftId
    ? await tx
        .select(shiftColumns)
        .from(drawerShifts)
        .where(
          and(eq(drawerShifts.propertyId, propertyId), eq(drawerShifts.id, shift.previousShiftId)),
        )
    : [];

  const movements = shift?.submittedAt
    ? await tx
        .select(movementColumns)
        .from(drawerMovements)
        .where(and(eq(drawerMovements.shiftId, shift.id), eq(drawerMovements.phase, 'handover')))
        .orderBy(desc(drawerMovements.createdAt), desc(drawerMovements.id))
        .limit(PREVIEW_LIMIT + 1)
    : [];

  const working = member.canChange() && member.can(PERMISSIONS.drawerWork);
  const open = !!shift && shift.submittedAt === null;
  const holder = shift?.holderId === member.userId;

  const canOverride =
    open && !holder && member.canChange() && member.can(PERMISSIONS.drawerSupervise);

  return {
    shift: shift ? DrawerRow.parse(shift) : null,
    previous: previous ?? null,
    movements: movements.slice(0, PREVIEW_LIMIT).toReversed(),
    moreMovements: movements.length > PREVIEW_LIMIT,
    canSubmit: (open && holder && working) || canOverride,
    canOverride,
    canAccept: !!shift?.submittedAt && shift.submittedBy !== member.userId && working,
  };
};

export const current = readsCore([PERMISSIONS.drawerWork, PERMISSIONS.drawerSupervise])
  .use(inProperty())
  .route({
    summary:
      'Show the current drawer, the last signed handover, cash moved while awaiting acceptance and who may sign',
  })
  .input(z.object({ propertyId: Id }))
  .output(
    z.object({
      shift: DrawerRow.nullable(),
      previous: DrawerRow.nullable(),
      members: z.array(DrawerMember),
      movements: z.array(DrawerMovement),
      moreMovements: z.boolean(),
      canSubmit: z.boolean(),
      canOverride: z.boolean(),
      canAccept: z.boolean(),
    }),
  )
  .handler(async ({ input: { propertyId }, context: { member } }) => {
    const state = await withOrg(member.orgId, (tx) => stateOf(tx, member, propertyId));

    const members = await drawerMembers(member.orgId, [
      ...shiftSigners(state.shift),
      ...shiftSigners(state.previous),
      ...state.movements.map((m) => m.actorId),
    ]);

    return { ...state, members };
  });
