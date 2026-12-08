import { randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { type CASH_POINTS, folioRefunds } from '#/db/schema/folios.ts';
import { fail } from '#/lib/errors.ts';
import { lockDrawer, postCash } from '#/modules/drawer/services/ledger.ts';
import { type FolioPaymentRow, type FolioRow, loadPayment, lockFolio } from '../models/model.ts';
import { refundPayment } from './record.ts';

type CashPoint = (typeof CASH_POINTS)[number];

/** Receipts, refunds and removals take the drawer lock before the folio row lock. */
export const lockRecordedPayment = async (
  tx: Tx,
  member: PluginMember,
  propertyId: string,
  paymentId: string,
  cashAt: CashPoint,
) => {
  const before = await loadPayment(tx, paymentId);

  if (cashAt === 'reception' && before.method === 'cash')
    await lockDrawer(tx, member.orgId, propertyId);

  const folio = await lockFolio(tx, before.folioId);

  return { folio, payment: await loadPayment(tx, paymentId) };
};

interface Refund {
  amount: number;
  reason: string;
  cashAt: CashPoint;
  idempotencyKey?: string | undefined;
}

/** A payment can have several equal partial refunds. Only the same request is a retry. */
const refundedBefore = async (
  tx: Tx,
  paymentId: string,
  userId: string,
  input: Refund,
  cashAt: CashPoint | null,
) => {
  if (!input.idempotencyKey) return false;

  const [prior] = await tx
    .select()
    .from(folioRefunds)
    .where(
      and(
        eq(folioRefunds.paymentId, paymentId),
        eq(folioRefunds.idempotencyKey, input.idempotencyKey),
      ),
    );

  if (!prior) return false;

  if (
    prior.actorId !== userId ||
    prior.amount !== input.amount ||
    prior.reason !== input.reason ||
    prior.cashAt !== cashAt
  ) {
    throw fail('TAKEN', 'This request already recorded a different refund', { field: 'requestId' });
  }

  return true;
};

/** The till handing back the cash can differ from the one that originally took the payment. */
export const refundAt = async (
  tx: Tx,
  member: PluginMember,
  folio: FolioRow,
  payment: FolioPaymentRow,
  input: Refund,
) => {
  const cashAt = payment.method === 'cash' ? input.cashAt : null;

  if (await refundedBefore(tx, payment.id, member.userId, input, cashAt)) return payment;

  const refunded = await refundPayment(tx, member, folio, payment, input);
  const { amount, reason, idempotencyKey } = input;
  const id = randomUUID();

  await tx.insert(folioRefunds).values({
    id,
    paymentId: payment.id,
    amount,
    reason,
    cashAt,
    idempotencyKey,
    orgId: member.orgId,
    actorId: member.userId,
    createdAt: new Date(),
  });

  if (cashAt === 'reception') {
    await postCash(tx, member, folio, {
      id,
      kind: 'refund',
      paymentId: payment.id,
      amount: -amount,
      reason,
      requestId: idempotencyKey,
    });
  }

  return refunded;
};
