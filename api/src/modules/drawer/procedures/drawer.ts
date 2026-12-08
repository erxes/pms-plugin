import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { drawerShifts } from '#/db/schema/drawer.ts';
import { fail } from '#/lib/errors.ts';
import { Id, IdempotencyKey, Money, Name } from '#/lib/validation.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { writes } from '#/orpc.ts';
import { CashCount, DrawerId, lockShift, ShiftRef, startShift } from '../models/model.ts';
import { currentShift, lockDrawer, manualMovement } from '../services/ledger.ts';
import { accept, submit } from './counts.ts';
import { day } from './day.ts';
import { current } from './current.ts';
import { movements } from './movements.ts';

const OnProperty = z.object({ propertyId: Id });

const open = writes(PERMISSIONS.drawerWork)
  .use(inProperty())
  .route({ summary: 'Open the first reception shift with the physical cash count in minor units' })
  .input(OnProperty.extend({ requestId: IdempotencyKey, amount: CashCount }))
  .output(DrawerId)
  .handler(async ({ input: { propertyId, requestId, amount }, context: { tx, member } }) => {
    await lockDrawer(tx, member.orgId, propertyId);

    const [existing] = await tx
      .select({
        id: drawerShifts.id,
        holderId: drawerShifts.holderId,
        openingCash: drawerShifts.openingCash,
      })
      .from(drawerShifts)
      .where(and(eq(drawerShifts.propertyId, propertyId), eq(drawerShifts.requestId, requestId)));

    if (existing) {
      if (existing.holderId !== member.userId || existing.openingCash !== amount) {
        throw fail(
          'TAKEN',
          'This request already opened the drawer with a different cashier or amount',
          {
            field: 'requestId',
          },
        );
      }

      return { id: existing.id };
    }

    if (await currentShift(tx, propertyId)) {
      throw fail('DRAWER_STATE', 'The first reception shift is already open');
    }

    // The saved counts use this property's currency for the life of the drawer.
    await loadProperty(tx, propertyId, 'share');

    return startShift(tx, member, {
      propertyId,
      requestId,
      openingCash: amount,
      openedAt: new Date(),
    });
  });

const move = writes(PERMISSIONS.drawerWork)
  .use(inProperty())
  .route({
    summary: 'Record cash added to or removed from the drawer and why, including during handover',
  })
  .input(
    ShiftRef.extend({
      requestId: IdempotencyKey,
      kind: z.enum(['add', 'remove']),
      amount: Money.min(1),
      reason: Name,
    }),
  )
  .output(DrawerId)
  .handler(async ({ input, context: { tx, member } }) => {
    const shift = await lockShift(tx, member, input);

    await manualMovement(tx, member, shift, input);

    return { id: shift.id };
  });

export const drawerProcedures = { current, open, move, submit, accept, day, movements };
