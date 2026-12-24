import { randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { type FOLIO_PAYMENT_METHODS, folioPayments } from '#/db/schema/folios.ts';
import type { PAYMENT_METHODS } from '#/db/schema/property.ts';
import { settingsFor } from '#/modules/settings/services/settings.ts';
import { addMovement, type ShiftRef } from '#/modules/shifts/services/shifts.ts';
import { fail, found } from '#/lib/errors.ts';
import {
  assertOpen,
  type FolioPaymentRow,
  type FolioRow,
  paymentColumns,
} from '../models/model.ts';
import { closeIfFinished } from './groups.ts';
import { announcePayment } from './announce.ts';
import { balanceChanged } from './balances.ts';
import { voidPendingInvoices } from './invoices.ts';
import { queuePaymentReceipt } from './paymentReceipts.ts';
import { refundShare } from './refundShare.ts';
import { confirmIfDepositPaid } from '#/modules/website/services/deposits.ts';
import { folioReason } from '#/manifest/summaries.ts';

type Method = (typeof PAYMENT_METHODS)[number];

const METHOD_NAMES = {
  invoice: 'Online payments',
  cash: 'Cash payments',
  card: 'Card payments',
  bank_transfer: 'Bank transfers',
  other: 'Other payments',
} satisfies Record<Method, string>;

/** Refuses a payment method the property has turned off. */
export const assertMethodOn = async (tx: Tx, propertyId: string, method: Method) => {
  const { paymentMethods } = await settingsFor(tx, propertyId);

  if (!paymentMethods.includes(method)) {
    throw fail('METHOD_OFF', `${METHOD_NAMES[method]} are turned off in PMS settings`, { method });
  }
};

export interface Recorded {
  method: Exclude<Method, 'invoice'>;
  amount: number;
  reference: string;
  idempotencyKey?: string | undefined;
}

/** How money handed back left the hotel: a card payment may go back in cash. */
export type RefundMethod = Recorded['method'];

/** Cash in another currency: what the guest handed over, at core's rate, less the change. */
export interface Foreign {
  currency: string;
  foreignAmount: number;
  rate: number;
  changeGiven: number;
}

/** Money taken by PMS or, for 'ota', by the OTA that sold the stay. */
export interface Saved extends Omit<Recorded, 'method'> {
  method: Exclude<(typeof FOLIO_PAYMENT_METHODS)[number], 'invoice'>;
  foreign?: Foreign;
}

const RECORDED = {
  cash: 'Payment recorded (cash)',
  card: 'Payment recorded (card)',
  bank_transfer: 'Payment recorded (bank transfer)',
  other: 'Payment recorded (other)',
  ota: 'Payment recorded (ota)',
} as const satisfies Record<Saved['method'], string>;

/** The payment one idempotency key already recorded on a folio, if any. */
export const recordedFor = async (tx: Tx, folioId: string, idempotencyKey: string | undefined) => {
  if (!idempotencyKey) return undefined;

  const [recorded] = await tx
    .select(paymentColumns)
    .from(folioPayments)
    .where(
      and(eq(folioPayments.folioId, folioId), eq(folioPayments.idempotencyKey, idempotencyKey)),
    );

  return recorded;
};

/**
 * How a payment gets its eBarimt receipt: payments taken together share the first one's id as
 * their group, and whoever takes them asks for the group's receipt once, after the last.
 */
export interface ReceiptOptions {
  receiptGroupId?: string | undefined;
  queueReceipt?: boolean;
  /** False when core issues no receipt for the folio: the row says why and nothing is queued. */
  issues?: boolean;
  /** The cash shift the money lands on, when the property uses shifts. */
  shift?: ShiftRef | null;
}

/** Puts a payment in the shift's drawer: foreign cash in its currency, the change out in ours. */
const moveTakings = async (
  tx: Tx,
  member: PluginMember,
  shift: ShiftRef,
  { method, amount, foreign }: Saved,
  paymentId: string,
) => {
  if (!foreign) {
    await addMovement(tx, member, shift, { kind: 'payment', method, amount, paymentId });

    return;
  }

  const { currency, foreignAmount, changeGiven } = foreign;

  await addMovement(tx, member, shift, {
    kind: 'payment',
    method,
    currency,
    amount: foreignAmount,
    paymentId,
  });

  if (changeGiven > 0) {
    await addMovement(tx, member, shift, {
      kind: 'payment',
      method,
      amount: -changeGiven,
      paymentId,
      note: 'Change',
    });
  }
};

/** Records money taken at the desk, by a method the hotel has turned on. */
export const recordPayment = async (
  tx: Tx,
  member: PluginMember,
  folio: FolioRow,
  input: Recorded,
  options: ReceiptOptions = {},
) => {
  assertOpen(folio);
  await assertMethodOn(tx, folio.propertyId, input.method);

  return savePayment(tx, member, folio, input, options);
};

/**
 * Records a payment on a locked, open folio: once per idempotency key. A walk-in bill has no stay
 * to end, so it closes once it is paid.
 */
export const savePayment = async (
  tx: Tx,
  member: PluginMember,
  folio: FolioRow,
  input: Saved,
  { receiptGroupId, queueReceipt = true, issues = true, shift }: ReceiptOptions = {},
) => {
  assertOpen(folio);

  const recorded = await recordedFor(tx, folio.id, input.idempotencyKey);

  if (recorded) return recorded;

  const { foreign, ...paid } = input;
  const id = randomUUID();

  const [saved] = await tx
    .insert(folioPayments)
    .values({
      ...paid,
      ...foreign,
      id,
      receiptGroupId: receiptGroupId ?? id,
      folioId: folio.id,
      orgId: member.orgId,
      paidAmount: input.amount,
      status: 'paid',
      createdBy: member.userId,
    })
    .returning(paymentColumns);

  const payment = found(saved, 'payment');

  if (shift) await moveTakings(tx, member, shift, input, payment.id);

  if (queueReceipt) {
    await queuePaymentReceipt(tx, member.orgId, payment.receiptGroupId, issues);
  }

  const { balance } = await balanceChanged(tx, folio, {
    orgId: member.orgId,
    reason: folioReason(RECORDED[input.method], {}),
    actorUserId: member.userId,
  });

  if (balance <= 0) await voidPendingInvoices(tx, member.orgId, folio.id);

  // A website booking's deposit sent by bank transfer, now recorded: it is booked, as when paid online.
  await confirmIfDepositPaid(tx, member.orgId, folio.id);

  await closeIfFinished(tx, folio, member.userId);

  await announcePayment(tx, folio, payment, {
    orgId: member.orgId,
    receivedBy: member.userId,
    refundedBy: member.userId,
    refundedBefore: 0,
  });
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'pms.folio.payment_recorded',
    targetType: 'folio',
    targetId: folio.id,
    targetLabel: folio.number,
    changes: { method: input.method, amount: input.amount, reference: input.reference },
  });

  return payment;
};

/**
 * Hands back part or all of a recorded payment on a locked folio. The refund is recorded, never
 * removed, and is at most what the payment still holds.
 */
export const refundPayment = async (
  tx: Tx,
  member: PluginMember,
  folio: FolioRow,
  payment: FolioPaymentRow,
  input: { amount: number; reason: string; method?: RefundMethod | undefined },
  { shift }: Pick<ReceiptOptions, 'shift'> = {},
) => {
  assertOpen(folio);

  const share = refundShare(folio, payment, input);
  const refundedAmount = payment.refundedAmount + share.amount;

  const [saved] = await tx
    .update(folioPayments)
    .set({
      refundedAmount,
      refundedAt: new Date(),
      foreignRefunded: share.foreignRefunded,
      status: refundedAmount === payment.paidAmount ? 'refunded' : 'paid',
    })
    .where(eq(folioPayments.id, payment.id))
    .returning(paymentColumns);

  const refunded = found(saved, 'payment');

  if (shift) {
    await addMovement(tx, member, shift, {
      kind: 'refund',
      method: input.method ?? payment.method,
      ...share.drawer,
      paymentId: payment.id,
    });
  }

  // Its receipt, if it was asked for, follows: core gives back the same and replaces or returns it.
  if (payment.receiptRequestedAt) {
    await queuePaymentReceipt(tx, member.orgId, payment.receiptGroupId);
  }

  await balanceChanged(tx, folio, {
    orgId: member.orgId,
    reason: folioReason('Payment refunded: {{reason}}', { reason: input.reason }),
    actorUserId: member.userId,
  });
  // Paid back to zero, as a payment that settles it: a walk-in bill or an ended stay's folio closes.
  await closeIfFinished(tx, folio, member.userId);
  await announcePayment(tx, folio, refunded, {
    orgId: member.orgId,
    receivedBy: payment.createdBy,
    refundedBy: member.userId,
    refundedBefore: payment.refundedAmount,
  });
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'pms.folio.payment_refunded',
    targetType: 'folio',
    targetId: folio.id,
    targetLabel: folio.number,
    changes: {
      paymentId: payment.id,
      method: payment.method,
      amount: share.amount,
      ...(payment.currency && { currency: payment.currency, foreignAmount: input.amount }),
      reason: input.reason,
      ...(input.method && { refundedIn: input.method }),
    },
  });

  return refunded;
};
