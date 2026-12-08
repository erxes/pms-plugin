import { and, eq, inArray, isNull } from 'drizzle-orm';
import { lockKey, type Tx } from '#/db/client.ts';
import { drawerMovements, drawerShifts } from '#/db/schema/drawer.ts';
import type { folios } from '#/db/schema/folios.ts';
import { properties } from '#/db/schema/property.ts';
import type { Actor } from '#/lib/actors.ts';
import { fail } from '#/lib/errors.ts';

type Shift = typeof drawerShifts.$inferSelect;

type Movement = Pick<
  typeof drawerMovements.$inferInsert,
  'id' | 'kind' | 'amount' | 'phase' | 'reason' | 'paymentId' | 'requestId' | 'afterCount'
>;

/** A property's receipt, refund, count and transfer take turns, including its first opening. */
export const lockDrawer = (tx: Tx, orgId: string, propertyId: string) =>
  lockKey(tx, orgId, `drawer:${propertyId}`);

const currentAt = (propertyId: string) =>
  and(eq(drawerShifts.propertyId, propertyId), isNull(drawerShifts.acceptedAt));

export const currentShift = async (tx: Tx, propertyId: string) =>
  (await tx.select().from(drawerShifts).where(currentAt(propertyId)))[0];

const phaseOf = (shift: Shift) => (shift.submittedAt === null ? 'shift' : 'handover');

/** Caller holds the drawer lock. A correction to a signed count is visible on its original period. */
const append = async (tx: Tx, member: Actor, shift: Shift, movement: Movement) => {
  await tx.insert(drawerMovements).values({
    ...movement,
    orgId: member.orgId,
    propertyId: shift.propertyId,
    shiftId: shift.id,
    actorId: member.userId,
    createdAt: new Date(),
  });

  if (movement.afterCount) return;

  const balance = shift.balance + movement.amount;

  if (!Number.isSafeInteger(balance)) {
    throw fail('AMOUNT_TOO_LARGE', 'The drawer balance exceeds the largest exact amount', {
      max: Number.MAX_SAFE_INTEGER,
    });
  }

  await tx
    .update(drawerShifts)
    .set({ balance, revision: shift.revision + 1 })
    .where(eq(drawerShifts.id, shift.id));
};

/** Money received or paid out at reception, on the current drawer even when the payment is older. */
export const postCash = async (
  tx: Tx,
  member: Actor,
  folio: Pick<typeof folios.$inferSelect, 'propertyId' | 'currency'>,
  entry: Pick<Movement, 'amount' | 'reason' | 'id' | 'requestId'> & {
    kind: 'receipt' | 'refund';
    paymentId: string;
  },
) => {
  const [drawer] = await tx
    .select({ shift: drawerShifts, currency: properties.currency })
    .from(drawerShifts)
    .innerJoin(properties, eq(properties.id, drawerShifts.propertyId))
    .where(currentAt(folio.propertyId));

  if (!drawer) return;

  if (drawer.currency !== folio.currency) {
    throw fail('DRAWER_CURRENCY', 'This folio and the reception drawer use different currencies', {
      currency: drawer.currency,
      folioCurrency: folio.currency,
    });
  }

  await append(tx, member, drawer.shift, { ...entry, phase: phaseOf(drawer.shift) });
};

/** Removing a false receipt corrects where it was counted. The cash the next holder received stays signed. */
export const correctCashReceipt = async (
  tx: Tx,
  member: Actor,
  paymentId: string,
  reason: string,
) => {
  const [original] = await tx
    .select({ shift: drawerShifts, phase: drawerMovements.phase, amount: drawerMovements.amount })
    .from(drawerMovements)
    .innerJoin(drawerShifts, eq(drawerShifts.id, drawerMovements.shiftId))
    .where(and(eq(drawerMovements.paymentId, paymentId), eq(drawerMovements.kind, 'receipt')));

  if (!original) return;

  const { shift, phase, amount } = original;

  await append(tx, member, shift, {
    kind: 'correction',
    phase,
    amount: -amount,
    paymentId,
    reason,
    afterCount: (phase === 'shift' ? shift.submittedAt : shift.acceptedAt) !== null,
  });
};

interface Manual {
  requestId: string;
  kind: 'add' | 'remove';
  amount: number;
  reason: string;
}

/** A retried movement still names the original shift, even after that drawer has changed hands. */
export const manualMovement = async (tx: Tx, member: Actor, shift: Shift, input: Manual) => {
  const [prior] = await tx
    .select()
    .from(drawerMovements)
    .where(
      and(
        eq(drawerMovements.propertyId, shift.propertyId),
        eq(drawerMovements.requestId, input.requestId),
        inArray(drawerMovements.kind, ['add', 'remove']),
      ),
    );

  const amount = input.kind === 'remove' ? -input.amount : input.amount;

  if (prior) {
    if (
      prior.shiftId !== shift.id ||
      prior.actorId !== member.userId ||
      prior.kind !== input.kind ||
      prior.amount !== amount ||
      prior.reason !== input.reason
    ) {
      throw fail('TAKEN', 'This request already recorded a different drawer movement', {
        field: 'requestId',
      });
    }

    return;
  }

  if (shift.acceptedAt) throw fail('DRAWER_STATE', 'This drawer has already been accepted');
  await append(tx, member, shift, { ...input, amount, phase: phaseOf(shift) });
};
