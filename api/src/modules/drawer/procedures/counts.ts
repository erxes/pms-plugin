import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { drawerShifts } from '#/db/schema/drawer.ts';
import { fail, found } from '#/lib/errors.ts';
import { Short } from '#/lib/validation.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { needs, writes } from '#/orpc.ts';
import { CashCount, DrawerId, lockShift, ShiftRef, startShift } from '../models/model.ts';

const Count = ShiftRef.extend({
  revision: z.int().nonnegative(),
  amount: CashCount,
  varianceReason: Short.default(''),
});

const Submission = Count.extend({ note: Short.default(''), overrideReason: Short.default('') });

type Shift = typeof drawerShifts.$inferSelect;

const checkCount = (shift: Shift, input: z.infer<typeof Count>) => {
  if (input.revision !== shift.revision) {
    throw fail(
      'DRAWER_CHANGED',
      'Cash moved while you were counting. Refresh the drawer and confirm your count again',
    );
  }

  if (input.amount !== shift.balance && !input.varianceReason) {
    throw fail(
      'DRAWER_VARIANCE_REASON',
      'Explain the difference between the physical count and the expected cash',
    );
  }
};

const sameSubmission = (shift: Shift, userId: string, input: z.infer<typeof Submission>) =>
  shift.submittedBy === userId &&
  shift.submitRevision === input.revision &&
  shift.countedCash === input.amount &&
  shift.varianceReason === input.varianceReason &&
  shift.note === input.note &&
  shift.overrideReason === input.overrideReason;

export const submit = writes([PERMISSIONS.drawerWork, PERMISSIONS.drawerSupervise])
  .use(inProperty())
  .route({
    summary:
      'Count and hand over the reception shift, recording any variance and a note for the next cashier',
  })
  .input(Submission)
  .output(DrawerId)
  .handler(async ({ input, context: { tx, member } }) => {
    const shift = await lockShift(tx, member, input);

    if (shift.submittedAt) {
      if (!sameSubmission(shift, member.userId, input)) {
        throw fail('DRAWER_STATE', 'A different handover is already recorded for this shift');
      }

      return { id: shift.id };
    }

    if (shift.holderId === member.userId) {
      needs(member, PERMISSIONS.drawerWork, 'hand over your shift');
    } else {
      needs(member, PERMISSIONS.drawerSupervise, 'hand over another cashier’s shift');

      if (!input.overrideReason) {
        throw fail('DRAWER_OVERRIDE_REASON', 'Explain why you counted for the shift holder');
      }
    }

    checkCount(shift, input);

    await tx
      .update(drawerShifts)
      .set({
        submittedAt: new Date(),
        submittedBy: member.userId,
        submitRevision: shift.revision,
        expectedCash: shift.balance,
        countedCash: input.amount,
        varianceReason: input.varianceReason,
        overrideReason: input.overrideReason,
        note: input.note,
        balance: input.amount,
        revision: shift.revision + 1,
      })
      .where(eq(drawerShifts.id, shift.id));

    return { id: shift.id };
  });

export const accept = writes(PERMISSIONS.drawerWork)
  .use(inProperty())
  .route({
    summary:
      'Accept a handover from another cashier and open a shift with the cash actually received',
  })
  .input(Count)
  .output(DrawerId)
  .handler(async ({ input, context: { tx, member } }) => {
    const shift = await lockShift(tx, member, input);

    if (!shift.submittedAt) throw fail('DRAWER_STATE', 'The shift holder has not handed over yet');

    if (shift.submittedBy === member.userId) {
      throw fail('DRAWER_RECEIVER_REQUIRED', 'A different member must accept the handover');
    }

    if (shift.acceptedAt) {
      if (
        shift.acceptedBy !== member.userId ||
        shift.acceptRevision !== input.revision ||
        shift.acceptedCash !== input.amount ||
        shift.acceptReason !== input.varianceReason
      ) {
        throw fail('DRAWER_STATE', 'A different acceptance is already recorded for this handover');
      }

      const [next] = await tx
        .select({ id: drawerShifts.id })
        .from(drawerShifts)
        .where(
          and(
            eq(drawerShifts.propertyId, shift.propertyId),
            eq(drawerShifts.previousShiftId, shift.id),
          ),
        );

      return found(next, 'drawer_shift');
    }

    checkCount(shift, input);
    const acceptedAt = new Date();
    await tx
      .update(drawerShifts)
      .set({
        acceptedAt,
        acceptedBy: member.userId,
        acceptRevision: shift.revision,
        acceptedExpected: shift.balance,
        acceptedCash: input.amount,
        acceptReason: input.varianceReason,
        revision: shift.revision + 1,
      })
      .where(eq(drawerShifts.id, shift.id));

    return startShift(tx, member, {
      propertyId: shift.propertyId,
      previousShiftId: shift.id,
      openingCash: input.amount,
      openedAt: acceptedAt,
    });
  });
