import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { lockKey, type Tx } from '#/db/client.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import { PAYMENT_METHODS } from '#/db/schema/property.ts';
import { checks, DISCOUNT_KINDS } from '#/db/schema/checks.ts';
import { writes } from '#/orpc.ts';
import { type FolioPaymentRow, lockFolio } from '#/modules/folios/models/model.ts';
import { totalOf } from '#/modules/folios/services/balances.ts';
import { queuePaymentReceipt } from '#/modules/folios/services/paymentReceipts.ts';
import { recordPayment } from '#/modules/folios/services/record.ts';
import { Id, IdempotencyKey, Money, Short } from '#/lib/validation.ts';
import { fail } from '#/lib/errors.ts';
import { inOutlet, ofRecord, Within } from '#/modules/access/scope.ts';
import { Check, loadCheck, lockOpenCheck } from '../models/model.ts';
import { confirmDue } from '#/modules/pricing/confirm.ts';
import { requireShift } from '#/modules/shifts/services/shifts.ts';
import { assertWithinLimit } from '#/modules/approvals/services/gate.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { quotedCheckLines } from '../services/checkPrices.ts';
import { chargesOf, dueOf } from '../services/pricing.ts';
import { billCheck, chargeCheckToRoom } from '../services/settle.ts';

const Checkout = Within.extend({ id: Id, expectedDue: z.int().nonnegative().optional() });

const chargeToRoom = writes(PERMISSIONS.checkWork)
  .use(ofRecord('check'))
  .use(inOutlet('check'))
  .route({ summary: "Close a check on an in-house guest's folio" })
  .input(Checkout.extend({ reservationId: Id }))
  .output(Check)
  .handler(async ({ input, context: { tx, member } }) => {
    await chargeCheckToRoom(tx, member, input);

    return loadCheck(tx, input.id);
  });

const bill = writes(PERMISSIONS.checkWork)
  .use(ofRecord('check'))
  .use(inOutlet('check'))
  .route({ summary: 'Close a check on a walk-in folio of its own, to pay' })
  .input(Checkout)
  .output(Check)
  .handler(async ({ input, context: { tx, member } }) => {
    await billCheck(tx, member, input.id, input.expectedDue);

    return loadCheck(tx, input.id);
  });

/**
 * Runs `step` on each value, one after the other, with what the earlier steps returned: each
 * payment reads the balance the last left.
 */
const inTurn = async <T, R>(
  values: T[],
  step: (value: T, earlier: R[]) => Promise<R>,
  earlier: R[] = [],
): Promise<R[]> => {
  const value = values[earlier.length];

  if (value === undefined) return earlier;

  return inTurn(values, step, [...earlier, await step(value, earlier)]);
};

/** Each payment of a `pay` call is recorded under the call's key and its place: `key:0`, `key:1`. */
const MOST_PAYMENTS = 10;

/** The payments an earlier press with this key recorded, in the order they were handed over. */
const takenBefore = async (tx: Tx, folioId: string, idempotencyKey: string) => {
  const keys = Array.from({ length: MOST_PAYMENTS }, (_, place) => `${idempotencyKey}:${place}`);

  const rows = await tx
    .select({ id: folioPayments.id, idempotencyKey: folioPayments.idempotencyKey })
    .from(folioPayments)
    .where(and(eq(folioPayments.folioId, folioId), inArray(folioPayments.idempotencyKey, keys)));

  return keys.flatMap((key) =>
    rows.filter((row) => row.idempotencyKey === key).map(({ id }) => id),
  );
};

/** The check, with the payments this call recorded (or an earlier press with its key did). */
const Paid = Check.extend({ paymentIds: z.array(z.string()) });

/**
 * Bills a check and takes what the table hands over, in one go: cash, a card or both. What is
 * left, if anything, is paid on the check's folio, by QR code for one.
 */
const pay = writes(PERMISSIONS.checkPay)
  .use(ofRecord('check'))
  .use(inOutlet('check'))
  .route({ summary: 'Bill a check and record the cash or card handed over in one go' })
  .input(
    Checkout.extend({
      payments: z
        .array(
          z.object({
            method: z.enum(PAYMENT_METHODS).exclude(['invoice']),
            amount: Money.min(1),
            reference: Short.default(''),
          }),
        )
        .min(1)
        .max(MOST_PAYMENTS),
      // The same for a double press: the check is paid once.
      idempotencyKey: IdempotencyKey,
    }),
  )
  .output(Paid)
  .handler(async ({ input, context: { tx, member } }) => {
    // A second press waits for the first to commit, then finds its payment and replays it.
    await lockKey(tx, member.orgId, `check-pay:${input.id}:${input.idempotencyKey}`);

    const paid = await loadCheck(tx, input.id);

    if (paid.folioId) {
      const again = await takenBefore(tx, paid.folioId, input.idempotencyKey);

      if (again.length) return { ...paid, paymentIds: again };
    }

    // A check billed already (say for a QR code the guest didn't pay) takes the cash or card on
    // its own walk-in folio; an open one is billed first, which needs the waiter's permission.
    // Only closing a check gives it a folio, so one without a room is billed.
    const billedOn = paid.reservationId ? null : paid.folioId;

    if (!billedOn && !member.can(PERMISSIONS.checkWork)) {
      throw fail('NOT_ALLOWED', 'Billing a check needs pms.check.work', {
        permission: PERMISSIONS.checkWork,
      });
    }

    // Cash and card handed over at the till land on the member's shift, refused before billing.
    const shift = await requireShift(tx, member, paid.propertyId);

    const folio = await lockFolio(
      tx,
      billedOn ?? (await billCheck(tx, member, input.id, input.expectedDue)),
    );

    const { balance } = await totalOf(tx, folio.id);
    confirmDue(balance, input.expectedDue);

    const handed = input.payments.reduce((sum, payment) => sum + payment.amount, 0);

    if (handed > balance) {
      throw fail('NOTHING_DUE', 'That is more than the check is due: give the change back', {
        due: balance,
      });
    }

    // The payments handed over together get one eBarimt receipt, asked for once they are all in.
    const recorded = await inTurn(input.payments, (payment, earlier: FolioPaymentRow[]) =>
      recordPayment(
        tx,
        member,
        folio,
        { ...payment, idempotencyKey: `${input.idempotencyKey}:${earlier.length}` },
        { receiptGroupId: earlier[0]?.id, queueReceipt: false, shift },
      ),
    );

    const [first] = recorded;

    if (first) {
      await queuePaymentReceipt(tx, member.orgId, first.id);
    }

    return { ...(await loadCheck(tx, input.id)), paymentIds: recorded.map(({ id }) => id) };
  });

export const DiscountInput = Within.extend({
  id: Id,
  kind: z.enum(DISCOUNT_KINDS).nullable(),
  value: z.int().min(0).max(1_000_000_000_00).default(0),
  reason: Short.default(''),
})
  .refine((input) => input.kind !== 'percent' || input.value <= 100, {
    path: ['value'],
    message: 'A percent is up to 100',
  })
  .refine((input) => input.kind === null || input.value > 0, {
    path: ['value'],
    message: 'Enter the discount',
  });

type DiscountChange = Pick<z.infer<typeof DiscountInput>, 'id' | 'kind' | 'value' | 'reason'>;

/** What a discount takes off a check of this subtotal, as `discountSql` works it out. */
const discountOn = (subtotal: number, { kind, value }: Pick<DiscountChange, 'kind' | 'value'>) => {
  if (kind === 'percent') return Math.round((subtotal * value) / 100);

  return kind === 'amount' ? Math.min(subtotal, value) : 0;
};

export const checkReduction = async (
  tx: Tx,
  check: Awaited<ReturnType<typeof loadCheck>>,
  change?: Pick<DiscountChange, 'kind' | 'value'>,
) => {
  const lines = await quotedCheckLines(tx, check);
  const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  const rules = await rulesFor(tx, await loadProperty(tx, check.propertyId));
  const due = (discount: number) => dueOf(chargesOf(rules, { ...check, discount }, lines)).due;

  if (!change)
    return due(discountOn(subtotal, { kind: check.discountKind, value: check.discountValue }));

  return due(0) - due(discountOn(subtotal, change));
};

/**
 * Sets or removes a check's discount, kept with the member who gave it (`by`) and when. One above
 * the property's approval limit is refused with `APPROVAL_REQUIRED` unless another member
 * `approved` it.
 */
export const discountCheck = async (
  tx: Tx,
  input: DiscountChange,
  by: string,
  approved = false,
) => {
  const check = await lockOpenCheck(tx, input.id);

  const reduction = await checkReduction(tx, await loadCheck(tx, check.id), input);

  if (!approved) await assertWithinLimit(tx, check.propertyId, reduction);

  await tx
    .update(checks)
    .set({
      approvedReduction: approved ? reduction : 0,
      discountKind: input.kind,
      discountValue: input.kind ? input.value : 0,
      discountReason: input.kind ? input.reason : '',
      discountedBy: input.kind ? by : null,
      discountedAt: input.kind ? new Date() : null,
    })
    .where(eq(checks.id, input.id));

  return loadCheck(tx, input.id);
};

/** A percent off the check's lines, or an amount off them, before tax; null takes it off. */
const discount = writes(PERMISSIONS.checkDiscount)
  .use(ofRecord('check'))
  .use(inOutlet('check'))
  .route({
    summary:
      "Set or remove a percent or amount off a check's lines before tax; above the property's approval limit, APPROVAL_REQUIRED",
  })
  .input(DiscountInput)
  .output(Check)
  .handler(({ input, context: { tx, member } }) => discountCheck(tx, input, member.userId));

export const settleProcedures = { chargeToRoom, bill, pay, discount };
