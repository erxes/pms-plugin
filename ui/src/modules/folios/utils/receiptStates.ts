import { NO_EBARIMT_CONFIG } from '@pms/api/receipt-errors';
import type { Payment } from '@/folios/types/folio.ts';
import type { Receipt } from '@/folios/types/receipt.ts';
import { inForce } from '@/folios/utils/receiptValues.ts';

/** What a payment row offers for its eBarimt receipt. */
export type ReceiptState =
  | { kind: 'none' }
  // Core's receipts are being read, or could not be read.
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'issue' }
  | { kind: 'issuing' }
  | { kind: 'print'; receiptId: string }
  // `error` null: the tax service has not answered in time. `failedReceiptId`: the receipt core
  // holds as failed, which core sends again; otherwise PMS issues it (`receipt.issue`).
  | { kind: 'retry'; error: string | null; failedReceiptId: string | null }
  // The tax service may have issued it without confirming: core sends nothing more until staff
  // check the eBarimt portal and send it again from core's settings, so the row offers nothing.
  | { kind: 'unconfirmed'; error: string | null }
  // One receipt for payments taken together: its action is on the `leadId` row.
  | { kind: 'grouped'; leadId: string };

export type ReceiptPayment = Pick<
  Payment,
  | 'id'
  | 'method'
  | 'status'
  | 'amount'
  | 'invoiceId'
  | 'receiptable'
  | 'receiptGroupId'
  | 'receiptRequestedAt'
  | 'receiptInvoiceId'
  | 'receiptError'
>;

/** A receipt sent again from this screen: the failed try it replaces, and when, server time. */
export interface Resent {
  receiptId: string | null;
  at: number;
}

export interface ReceiptFacts {
  /** Core's receipts for the folio; undefined until read. */
  receipts: Receipt[] | undefined;
  /**
   * Core's receipts, or the payments' receipt fields, could not be read at the last try: a
   * receipt on its way can't be followed, so the row says so instead of waiting on.
   */
  failed?: boolean;
  /** The server's time at its last answer; null until it answered. */
  now: number | null;
  /** By invoice id. */
  resent?: ReadonlyMap<string, Resent>;
  /**
   * Payments just taken on a confirmation screen. A gateway one's receipt core issues on its
   * own: awaited from `since`, server time (null until the server answered after the screen
   * opened). `issues` false: core issues none for the folio (no config on, or not tögrög), so
   * none is awaited and a recorded one says why; undefined: not known yet.
   */
  awaited?: { paymentIds: ReadonlySet<string>; since: number | null; issues?: boolean };
}

/** How long a receipt may be on its way, by the server's clock, before the row offers a retry. */
export const RECEIPT_WAIT_MS = 60_000;

const NONE = new Map<string, Resent>();

/** Waiting since `askedAt`: on its way, not answered in time, or not readable. */
const waitingSince = (askedAt: number, { now, failed }: ReceiptFacts): ReceiptState => {
  if (now !== null && now - askedAt > RECEIPT_WAIT_MS) {
    return { kind: 'retry', error: null, failedReceiptId: null };
  }

  return failed ? { kind: 'unavailable' } : { kind: 'issuing' };
};

/** What core's receipts say of the invoice's receipt; null when they say nothing yet. */
const coreStateOf = (
  invoiceId: string,
  { receipts, failed, resent = NONE }: ReceiptFacts,
): ReceiptState | null => {
  if (!receipts) return { kind: failed ? 'unavailable' : 'loading' };

  const puts = receipts.filter(
    (receipt) => receipt.kind === 'put' && receipt.invoiceId === invoiceId && !receipt.inactiveAt,
  );

  // First: the receipt it replaces stays in force until core hears back, yet may be gone.
  const unconfirmed = puts.find((receipt) => receipt.status === 'unconfirmed');

  if (unconfirmed) return { kind: 'unconfirmed', error: unconfirmed.error };

  const current = puts.find(inForce);

  if (current) return { kind: 'print', receiptId: current.id };

  // A failed try sent again from here waits for core's next one.
  const refused = puts.find(
    (receipt) => receipt.status === 'failed' && receipt.id !== resent.get(invoiceId)?.receiptId,
  );

  return refused ? { kind: 'retry', error: refused.error, failedReceiptId: refused.id } : null;
};

/** A payment's receipt state on its own. */
const ownStateOf = (payment: ReceiptPayment, facts: ReceiptFacts): ReceiptState => {
  // Set by PMS on a refusal, a missing config or a refund core missed, cancelled rows included.
  if (payment.receiptError !== null) {
    return { kind: 'retry', error: payment.receiptError, failedReceiptId: null };
  }

  const gateway = payment.method === 'invoice';

  // A gateway invoice gets its receipt once paid; a recorded payment while it still holds money.
  if (gateway ? payment.status !== 'paid' : !payment.receiptable) return { kind: 'none' };

  const invoiceId = payment.receiptInvoiceId ?? payment.invoiceId;
  const core = invoiceId === null ? null : coreStateOf(invoiceId, facts);

  if (core) return core;

  if (gateway) {
    // Core issues a gateway invoice's receipt itself, or none when it was turned off.
    const resent = invoiceId === null ? undefined : facts.resent?.get(invoiceId);

    if (resent) return waitingSince(resent.at, facts);

    const { awaited } = facts;

    // As on the payment's row, a receipt core will not issue is none: nothing to wait for.
    return awaited?.paymentIds.has(payment.id) && awaited.issues !== false
      ? waitingSince(awaited.since ?? Number.POSITIVE_INFINITY, facts)
      : { kind: 'none' };
  }

  // Recorded before receipts came from payments.
  if (!payment.receiptRequestedAt) {
    return payment.receiptInvoiceId
      ? { kind: 'retry', error: null, failedReceiptId: null }
      : { kind: 'issue' };
  }

  const { awaited } = facts;

  // Asked for while no config was on: core will refuse it, so say why now instead of waiting.
  if (awaited?.paymentIds.has(payment.id) && awaited.issues === false) {
    return { kind: 'retry', error: NO_EBARIMT_CONFIG, failedReceiptId: null };
  }

  return waitingSince(payment.receiptRequestedAt.getTime(), facts);
};

/**
 * Each payment's receipt state, by payment id. Payments confirmed together share one receipt:
 * the largest of them (the first on a tie) carries its action, the others point to it.
 */
export const receiptStatesOf = (
  payments: ReceiptPayment[],
  facts: ReceiptFacts,
): Map<string, ReceiptState> => {
  const states = new Map(payments.map((payment) => [payment.id, ownStateOf(payment, facts)]));
  const leads = new Map<string, ReceiptPayment>();

  for (const payment of payments) {
    const lead = leads.get(payment.receiptGroupId);

    if (states.get(payment.id)?.kind !== 'none' && (!lead || payment.amount > lead.amount)) {
      leads.set(payment.receiptGroupId, payment);
    }
  }

  for (const payment of payments) {
    const lead = leads.get(payment.receiptGroupId);

    if (lead && lead.id !== payment.id && states.get(payment.id)?.kind !== 'none') {
      states.set(payment.id, { kind: 'grouped', leadId: lead.id });
    }
  }

  return states;
};

/** One payment's receipt state, among the folio's `payments` it may share a receipt with. */
export const receiptStateOf = (
  payment: ReceiptPayment,
  facts: ReceiptFacts,
  payments: ReceiptPayment[] = [payment],
): ReceiptState => receiptStatesOf(payments, facts).get(payment.id) ?? { kind: 'none' };

/** Whether a receipt is on its way, so its state is read again: polling stops once none is. */
export const anyIssuing = (states: ReadonlyMap<string, ReceiptState>) =>
  [...states.values()].some(({ kind }) => kind === 'issuing');

/** The row's one receipt button; reading again and printing need only the folio. */
export const receiptButtonOf = (state: ReceiptState, canManage: boolean) => {
  if (state.kind === 'print') return 'print';

  if (state.kind === 'unavailable') return 'read';

  if (!canManage) return null;

  return state.kind === 'issue' || state.kind === 'retry' ? state.kind : null;
};

/** How often a receipt on its way is read again. */
export const POLL_MS = 2000;

/** After a failed read, how often a receipt that could not be read is read again… */
export const REREAD_MS = 10_000;

/** …and for how long since the last good read, after which only the row's button reads again. */
export const REREAD_FOR_MS = 120_000;

/**
 * When to read the receipts again: soon while one is on its way; slower, for a while, while one
 * could not be read, so a blip heals by itself; never once each is known. `unreadSince` is the
 * last good read (or the screen's opening), null while no read is failing.
 */
export const nextReadIn = (
  states: ReadonlyMap<string, ReceiptState>,
  { unreadSince, now }: { unreadSince: number | null; now: number },
): number | false => {
  if (anyIssuing(states)) return POLL_MS;

  const unread = [...states.values()].some(({ kind }) => kind === 'unavailable');

  return unread && unreadSince !== null && now - unreadSince < REREAD_FOR_MS ? REREAD_MS : false;
};

type LivePayment = Pick<
  ReceiptPayment,
  'id' | 'receiptGroupId' | 'receiptRequestedAt' | 'receiptInvoiceId' | 'receiptError'
>;

/** The folio's payments with the receipt fields of a newer read of them. */
export const withLive = <T extends ReceiptPayment>(
  payments: T[],
  live: LivePayment[] | undefined,
): T[] => {
  if (!live) return payments;

  const byId = new Map(live.map((each) => [each.id, each]));

  return payments.map((payment) => ({ ...payment, ...byId.get(payment.id) }));
};

/**
 * What changes when a receipt moves on: the payments' receipt fields and core's receipts. The
 * folio is read again only when this changes.
 */
export const receiptChangeKey = (
  live: LivePayment[] | undefined,
  receipts: Receipt[] | undefined,
) =>
  JSON.stringify([
    live?.map((each) => [
      each.id,
      each.receiptRequestedAt?.getTime() ?? null,
      each.receiptInvoiceId,
      each.receiptError,
    ]) ?? null,
    receipts?.map((receipt) => [receipt.id, receipt.status, receipt.inactiveAt]) ?? null,
  ]);

/**
 * The invoices whose receipts the payment rows stand for: the list of receipts below offers
 * nothing more for their current ones, which the rows print or send again.
 */
export const invoicesOnRows = (
  payments: ReceiptPayment[],
  states: ReadonlyMap<string, ReceiptState>,
) =>
  new Set(
    payments.flatMap((payment) => {
      const invoiceId = payment.receiptInvoiceId ?? payment.invoiceId;
      const kind = states.get(payment.id)?.kind ?? 'none';

      return invoiceId !== null && kind !== 'none' ? [invoiceId] : [];
    }),
  );

/**
 * The payments carrying the receipt actions of those a confirmation took: one per receipt, so
 * payments taken together (a split) show one. Payments with no receipt are left out.
 */
export const receiptLeadsOf = (
  paymentIds: readonly string[],
  states: ReadonlyMap<string, ReceiptState>,
) => {
  const leads = paymentIds.flatMap((id) => {
    const state = states.get(id) ?? { kind: 'none' };

    if (state.kind === 'none') return [];

    return [state.kind === 'grouped' ? state.leadId : id];
  });

  return [...new Set(leads)];
};

/**
 * A query's answer only when it came at or after `openedAt` (client time): a cached one from
 * before a screen opened says nothing of when that screen's wait began.
 */
export const answeredSince = <T>(
  query: { data?: T; dataUpdatedAt: number } | undefined,
  openedAt: number,
): T | undefined => (query && query.dataUpdatedAt >= openedAt ? query.data : undefined);
