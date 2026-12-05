import { checked, text } from '~/lib/form.ts';
import type { Payment } from '@/folios/types/folio.ts';
import type { Receipt } from '@/folios/types/receipt.ts';

/**
 * The receipt a payment gets: none when "No eBarimt receipt" is on, otherwise
 * for whoever the one field names. 8 digits is a person's consumer number,
 * anything else a company's register or tax number; empty is a person.
 */
export const receiptOf = (form: FormData) => {
  if (checked(form, 'noReceipt')) return { taxReceipt: false };

  const value = text(form, 'receiptFor');

  if (!value) return { taxReceipt: true };

  return {
    taxReceipt: true,
    taxBuyer: /^\d{8}$/u.test(value) ? { consumerNo: value } : { companyNo: value },
  };
};

export const buyerOf = (receipt: Receipt) =>
  receipt.customerName ?? receipt.customerTin ?? receipt.consumerNo;

/** An issued receipt still in force: core prints and emails only that one. */
export const inForce = (receipt: Receipt) =>
  receipt.kind === 'put' && receipt.status === 'success' && !receipt.inactiveAt;

/** What a payment row offers for its eBarimt receipt. */
export type ReceiptState =
  | { kind: 'none' }
  | { kind: 'issue' }
  | { kind: 'issuing' }
  | { kind: 'print'; receiptId: string }
  // `error` null: the tax service has not answered in time. `resendInvoiceId`: core holds the
  // invoice, so core sends its receipt again; otherwise PMS issues it (`receipt.issue`).
  | { kind: 'retry'; error: string | null; resendInvoiceId: string | null }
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

/** How long a receipt may be on its way before the row offers to try again. */
export const RECEIPT_WAIT_MS = 60_000;

/** A payment's receipt state on its own, at `now`. */
const ownStateOf = (payment: ReceiptPayment, receipts: Receipt[], now: number): ReceiptState => {
  // Set by PMS on a refusal, a missing config or a refund core missed, cancelled rows included.
  if (payment.receiptError !== null) {
    return { kind: 'retry', error: payment.receiptError, resendInvoiceId: null };
  }

  const gateway = payment.method === 'invoice';

  // A gateway invoice gets its receipt once paid; a recorded payment while it still holds money.
  if (gateway ? payment.status !== 'paid' : !payment.receiptable) return { kind: 'none' };

  const invoiceId = payment.receiptInvoiceId ?? payment.invoiceId;

  const puts =
    invoiceId === null
      ? []
      : receipts.filter((receipt) => receipt.kind === 'put' && receipt.invoiceId === invoiceId);

  const current = puts.find(inForce);

  if (current) return { kind: 'print', receiptId: current.id };

  const failed = puts.find((receipt) => receipt.status === 'failed' && !receipt.inactiveAt);

  if (invoiceId !== null && failed) {
    return { kind: 'retry', error: failed.error, resendInvoiceId: invoiceId };
  }

  // Core issues a gateway invoice's receipt itself, or none when it was turned off.
  if (gateway) return { kind: 'none' };

  // Recorded before receipts came from payments.
  if (!payment.receiptRequestedAt && !payment.receiptInvoiceId) return { kind: 'issue' };

  // A receipt core holds and the tax service has not answered yet counts from when core made it,
  // so a Retry pressed long after the payment was taken waits again.
  const pending = puts.find((receipt) => receipt.status === 'pending' && !receipt.inactiveAt);

  const askedAt = Math.max(
    payment.receiptRequestedAt?.getTime() ?? 0,
    pending ? new Date(pending.createdAt).getTime() : 0,
  );

  if (now - askedAt > RECEIPT_WAIT_MS) {
    return { kind: 'retry', error: null, resendInvoiceId: payment.receiptInvoiceId };
  }

  return { kind: 'issuing' };
};

/**
 * Each payment's receipt state, by payment id. Payments confirmed together share one receipt:
 * the largest of them (the first on a tie) carries its action, the others point to it.
 */
export const receiptStatesOf = (
  payments: ReceiptPayment[],
  receipts: Receipt[],
  now: number,
): Map<string, ReceiptState> => {
  const states = new Map(
    payments.map((payment) => [payment.id, ownStateOf(payment, receipts, now)]),
  );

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
  receipts: Receipt[],
  { payments = [payment], now = Date.now() }: { payments?: ReceiptPayment[]; now?: number } = {},
): ReceiptState => receiptStatesOf(payments, receipts, now).get(payment.id) ?? { kind: 'none' };
