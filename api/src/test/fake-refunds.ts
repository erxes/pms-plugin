import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { dataOf, type FakeInvoice, invoiceOf, issueReceipt, shown } from './fake-payments.ts';
import { loseAnswer } from './fake-recorded.ts';

// Core's refunds of paid invoices, and what its eBarimt sync does with them, in memory for fake-core.ts.

interface FakeRefund {
  id: string;
  invoiceId: string;
  amount: number;
  reason: string;
  method: 'manual' | 'gateway';
  status: 'succeeded';
  dedupeKey: string | null;
}

const refunds = new Map<string, FakeRefund[]>();

/** The refunds core made for the organisation, oldest first. */
export const refundsOf = (org: string) => refunds.get(org) ?? [];

const holds = new Map<string, { waiting: number; open: Promise<void>; release: () => void }>();

/**
 * Core answers none of the organisation's next `calls` refunds until all of them have come in, so
 * they race.
 */
export const holdRefunds = (org: string, calls: number) => {
  const { promise, resolve } = Promise.withResolvers<void>();

  holds.set(org, { waiting: calls, open: promise, release: resolve });
};

/** How many of the organisation's held refunds wait for the rest. */
export const heldRefunds = (org: string) => {
  const hold = holds.get(org);

  return hold ? hold.waiting : 0;
};

const awaitHold = async (org: string) => {
  const hold = holds.get(org);

  if (!hold) return;
  hold.waiting -= 1;

  if (hold.waiting <= 0) {
    holds.delete(org);
    hold.release();
  }

  await hold.open;
};

/**
 * Core's eBarimt sync after `core.payment.refunded`: the invoice's receipt is replaced by one for
 * what it still holds, or returned when it holds nothing.
 */
const resync = (org: string, invoice: FakeInvoice) => {
  const active = dataOf(org).receipts.find(
    (receipt) =>
      receipt.invoiceId === invoice.id &&
      receipt.kind === 'put' &&
      receipt.status === 'success' &&
      !receipt.inactiveAt,
  );

  if (!active) return;

  const kept = invoice.amount - (invoice.refunded ?? 0);

  active.inactiveAt = new Date().toISOString();
  issueReceipt(
    org,
    invoice.id,
    kept > 0
      ? { totalAmount: kept, totalVat: Math.round(kept / 11) }
      : { kind: 'return', totalAmount: active.totalAmount, lottery: null, qrData: null },
  );
};

/**
 * Core gives back what is left of a paid invoice, or `amount` of it: through its gateway, or
 * `manual` for money given back outside erxes, which is the only way for a recorded payment. One
 * refund per dedupe key: a later call with it gets that refund and the invoice as it is now.
 */
export const fakeRefund =
  (org: string) =>
  async (input: {
    id: string;
    amount?: number;
    reason: string;
    manual?: boolean;
    dedupeKey?: string;
  }) => {
    await awaitHold(org);

    const invoice = invoiceOf(dataOf(org), input.id);
    const made = refundsOf(org);

    const known = made.find(
      (refund) => refund.invoiceId === invoice.id && refund.dedupeKey === input.dedupeKey,
    );

    if (input.dedupeKey && known) return { refund: known, invoice: shown(invoice) };

    const before = invoice.refunded ?? 0;
    const left = invoice.paid ? invoice.amount - before : 0;
    const back = input.amount ?? left;

    if (left < 1 || back > left) throw new ORPCError('NOT_REFUNDABLE', { status: 409 });

    if (!input.manual && invoice.method) {
      throw new ORPCError('PARTIAL_NOT_SUPPORTED', { status: 409 });
    }

    const refund: FakeRefund = {
      id: randomUUID(),
      invoiceId: invoice.id,
      amount: back,
      reason: input.reason,
      method: input.manual ? 'manual' : 'gateway',
      status: 'succeeded',
      dedupeKey: input.dedupeKey ?? null,
    };

    refunds.set(org, [...made, refund]);
    invoice.refunded = before + back;
    resync(org, invoice);
    loseAnswer(org);

    return { refund, invoice: shown(invoice) };
  };
