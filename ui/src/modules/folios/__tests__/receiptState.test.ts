import { describe, expect, it } from 'vite-plus/test';
import type { Receipt } from '@/folios/types/receipt.ts';
import {
  RECEIPT_WAIT_MS,
  type ReceiptPayment,
  receiptStateOf,
  receiptStatesOf,
} from '@/folios/utils/receiptValues.ts';

const ASKED = new Date('2026-12-05T10:00:00Z');
const SOON = ASKED.getTime() + 5_000;

/** A cash payment recorded now, its receipt asked for and not issued yet. */
const cash = (change: Partial<ReceiptPayment> = {}): ReceiptPayment => ({
  id: 'pay-1',
  method: 'cash',
  status: 'paid',
  amount: 20_000_00,
  invoiceId: null,
  receiptable: true,
  receiptGroupId: change.id ?? 'pay-1',
  receiptRequestedAt: ASKED,
  receiptInvoiceId: null,
  receiptError: null,
  ...change,
});

const receipt = (change: Partial<Receipt> = {}): Receipt => ({
  id: 'rcp-1',
  invoiceId: 'inv-1',
  kind: 'put',
  status: 'success',
  buyerType: 'B2C_RECEIPT',
  customerTin: null,
  customerName: null,
  consumerNo: null,
  totalAmount: 20_000_00,
  totalVat: 0,
  totalCityTax: 0,
  billId: 'BILL-1',
  billDate: null,
  lottery: null,
  qrData: null,
  error: null,
  inactiveAt: null,
  createdAt: ASKED.toISOString(),
  ...change,
});

describe('the eBarimt action of a payment row', () => {
  it('waits while the receipt is on its way, then prints it once core issued it', () => {
    const asked = cash();
    const recorded = cash({ receiptInvoiceId: 'inv-1' });

    expect(receiptStateOf(asked, [], { now: SOON })).toEqual({ kind: 'issuing' });
    expect(receiptStateOf(recorded, [], { now: SOON })).toEqual({ kind: 'issuing' });
    expect(receiptStateOf(recorded, [receipt({ status: 'pending' })], { now: SOON })).toEqual({
      kind: 'issuing',
    });
    expect(receiptStateOf(recorded, [receipt()], { now: SOON })).toEqual({
      kind: 'print',
      receiptId: 'rcp-1',
    });
  });

  it('prints the receipt in force, not one replaced or another payment’s', () => {
    const recorded = cash({ receiptInvoiceId: 'inv-1' });

    const receipts = [
      receipt({ id: 'other', invoiceId: 'inv-2' }),
      receipt({ id: 'old', inactiveAt: ASKED.toISOString() }),
      receipt({ id: 'return', kind: 'return' }),
      receipt({ id: 'now' }),
    ];

    expect(receiptStateOf(recorded, receipts, { now: SOON })).toEqual({
      kind: 'print',
      receiptId: 'now',
    });
  });

  it('offers to send again a receipt core failed to issue, on its invoice', () => {
    const recorded = cash({ receiptInvoiceId: 'inv-1' });
    const failed = receipt({ status: 'failed', error: 'PosAPI is offline' });

    expect(receiptStateOf(recorded, [failed], { now: SOON })).toEqual({
      kind: 'retry',
      error: 'PosAPI is offline',
      resendInvoiceId: 'inv-1',
    });
  });

  it('offers Issue for a payment from before receipts came from payments', () => {
    expect(receiptStateOf(cash({ receiptRequestedAt: null }), [], { now: SOON })).toEqual({
      kind: 'issue',
    });
  });

  it('offers Retry with the reason PMS kept, before anything else', () => {
    const refused = cash({ receiptError: 'Set up an eBarimt config for this property' });

    expect(receiptStateOf(refused, [], { now: SOON })).toEqual({
      kind: 'retry',
      error: 'Set up an eBarimt config for this property',
      resendInvoiceId: null,
    });
  });

  it('offers Retry on a cancelled or refunded row whose receipt core did not give back', () => {
    const error = 'eBarimt receipt not updated after refund: retry';

    const cancelled = cash({
      status: 'cancelled',
      receiptable: false,
      receiptInvoiceId: 'inv-1',
      receiptError: error,
    });

    const refunded = cash({
      status: 'refunded',
      receiptable: false,
      receiptInvoiceId: 'inv-1',
      receiptError: `${error} (Bill not found)`,
    });

    // The receipt is still in force: printing it would claim money the hotel gave back.
    for (const payment of [cancelled, refunded]) {
      expect(receiptStateOf(payment, [receipt()], { now: SOON })).toEqual({
        kind: 'retry',
        error: payment.receiptError,
        resendInvoiceId: null,
      });
    }
  });

  it('offers to try again once the tax service has not answered in time', () => {
    const late = ASKED.getTime() + RECEIPT_WAIT_MS + 1;

    expect(receiptStateOf(cash(), [], { now: late })).toEqual({
      kind: 'retry',
      error: null,
      resendInvoiceId: null,
    });
    expect(receiptStateOf(cash({ receiptInvoiceId: 'inv-1' }), [], { now: late })).toEqual({
      kind: 'retry',
      error: null,
      resendInvoiceId: 'inv-1',
    });
  });

  it('waits again for a receipt core made when Retry was pressed long after the payment', () => {
    const later = ASKED.getTime() + 10 * RECEIPT_WAIT_MS;
    const recorded = cash({ receiptInvoiceId: 'inv-1' });

    const pending = receipt({
      status: 'pending',
      createdAt: new Date(later - 5_000).toISOString(),
    });

    expect(receiptStateOf(recorded, [pending], { now: later })).toEqual({ kind: 'issuing' });
    expect(receiptStateOf(recorded, [], { now: later })).toMatchObject({ kind: 'retry' });
  });

  it('offers nothing for a payment that gets no receipt of its own', () => {
    const none = { kind: 'none' };

    // Imported, taken another way, or in another currency: the API says not receiptable.
    expect(
      receiptStateOf(cash({ receiptable: false, receiptRequestedAt: null }), [], { now: SOON }),
    ).toEqual(none);
    expect(
      receiptStateOf(cash({ method: 'other', receiptable: false }), [], { now: SOON }),
    ).toEqual(none);
    // Cancelled once its receipt was given back.
    expect(
      receiptStateOf(
        cash({ status: 'cancelled', receiptable: false, receiptInvoiceId: 'inv-1' }),
        [receipt({ inactiveAt: ASKED.toISOString() }), receipt({ id: 'ret', kind: 'return' })],
        { now: SOON },
      ),
    ).toEqual(none);
  });

  it('leaves a gateway invoice to its own flow until it is paid and receipted', () => {
    const invoice = cash({
      method: 'invoice',
      status: 'pending',
      invoiceId: 'inv-1',
      receiptable: false,
      receiptRequestedAt: null,
    });

    const paid = { ...invoice, status: 'paid' as const };

    expect(receiptStateOf(invoice, [receipt()], { now: SOON })).toEqual({ kind: 'none' });
    expect(receiptStateOf(paid, [], { now: SOON })).toEqual({ kind: 'none' });
    expect(receiptStateOf(paid, [receipt()], { now: SOON })).toEqual({
      kind: 'print',
      receiptId: 'rcp-1',
    });
    expect(receiptStateOf(paid, [receipt({ status: 'failed', error: 'Timeout' })])).toEqual({
      kind: 'retry',
      error: 'Timeout',
      resendInvoiceId: 'inv-1',
    });
  });

  it('puts the one receipt of payments taken together on the largest of them', () => {
    const card = cash({ id: 'pay-2', method: 'card', amount: 8_000_00, receiptGroupId: 'pay-1' });
    const split = [cash({ amount: 12_000_00 }), card];

    const issued = split.map((payment) => ({ ...payment, receiptInvoiceId: 'inv-1' }));
    const alone = cash({ id: 'pay-3', amount: 5_000_00 });

    expect(Object.fromEntries(receiptStatesOf([...split, alone], [], SOON))).toEqual({
      'pay-1': { kind: 'issuing' },
      'pay-2': { kind: 'grouped', leadId: 'pay-1' },
      'pay-3': { kind: 'issuing' },
    });
    expect(receiptStateOf(issued[1] ?? card, [receipt()], { payments: issued, now: SOON })).toEqual(
      { kind: 'grouped', leadId: 'pay-1' },
    );
    expect(receiptStateOf(issued[0] ?? card, [receipt()], { payments: issued, now: SOON })).toEqual(
      { kind: 'print', receiptId: 'rcp-1' },
    );

    // The larger one cancelled and given back: the card row carries the replaced receipt.
    const cancelled = cash({
      amount: 12_000_00,
      status: 'cancelled',
      receiptable: false,
      receiptInvoiceId: 'inv-1',
    });

    const left = [cancelled, issued[1] ?? card];

    expect(Object.fromEntries(receiptStatesOf(left, [receipt({ id: 'rcp-2' })], SOON))).toEqual({
      'pay-1': { kind: 'none' },
      'pay-2': { kind: 'print', receiptId: 'rcp-2' },
    });
  });

  it('shows the group’s refusal once, on the row that carries the receipt', () => {
    const error = 'Set up an eBarimt config for this property';

    const split = [
      cash({ amount: 8_000_00, receiptError: error }),
      cash({ id: 'pay-2', amount: 12_000_00, receiptGroupId: 'pay-1', receiptError: error }),
    ];

    expect(Object.fromEntries(receiptStatesOf(split, [], SOON))).toEqual({
      'pay-1': { kind: 'grouped', leadId: 'pay-2' },
      'pay-2': { kind: 'retry', error, resendInvoiceId: null },
    });
  });
});
