import type { Receipt } from '@/folios/types/receipt.ts';
import {
  RECEIPT_WAIT_MS,
  type ReceiptFacts,
  type ReceiptPayment,
} from '@/folios/utils/receiptStates.ts';

export const ASKED = new Date('2026-12-05T10:00:00Z');
export const SOON = ASKED.getTime() + 5_000;
export const LATE = ASKED.getTime() + RECEIPT_WAIT_MS + 1;
export const NO_CONFIG = 'Set up an eBarimt config for this property';

/** A cash payment recorded now, its receipt asked for and not issued yet. */
export const cash = (change: Partial<ReceiptPayment> = {}): ReceiptPayment => ({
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

export const receipt = (change: Partial<Receipt> = {}): Receipt => ({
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

/** Core's receipts as read, and the server's time then. */
export const facts = (
  receipts: Receipt[] = [],
  change: Partial<ReceiptFacts> = {},
): ReceiptFacts => ({
  receipts,
  now: SOON,
  ...change,
});

export const retry = (error: string | null, failedReceiptId: string | null = null) => ({
  kind: 'retry',
  error,
  failedReceiptId,
});
