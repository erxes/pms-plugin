import { randomUUID } from 'node:crypto';
import type { EbarimtReceipt, TaxBuyer } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

// Core's payment invoices and eBarimt receipts, in memory for fake-core.ts.

interface FakeInvoice {
  id: string;
  amount: number;
  referenceId: string;
  taxBuyer: TaxBuyer | null;
  taxReceipt: boolean;
}

type FakeReceipt = Pick<
  EbarimtReceipt,
  | 'id'
  | 'invoiceId'
  | 'kind'
  | 'status'
  | 'buyerType'
  | 'customerTin'
  | 'customerName'
  | 'consumerNo'
  | 'totalAmount'
  | 'totalVat'
  | 'totalCityTax'
  | 'billId'
  | 'billDate'
  | 'lottery'
  | 'qrData'
  | 'error'
  | 'inactiveAt'
  | 'createdAt'
> & { referenceId: string };

interface PaymentData {
  invoices: Map<string, FakeInvoice>;
  receipts: FakeReceipt[];
}

const orgs = new Map<string, PaymentData>();

const dataOf = (org: string) => {
  const known = orgs.get(org);

  if (known) return known;

  const data: PaymentData = { invoices: new Map(), receipts: [] };

  orgs.set(org, data);

  return data;
};

const missing = () => new ORPCError('NOT_FOUND', { status: 404 });

const invoiceOf = (data: PaymentData, id: string) => {
  const invoice = data.invoices.get(id);

  if (!invoice) throw missing();

  return invoice;
};

export const fakePayments = (org: string) => {
  const data = dataOf(org);

  return {
    createInvoice: async (input: {
      amount: number;
      referenceId: string;
      taxBuyer?: TaxBuyer;
      taxReceipt?: boolean;
    }) => {
      const invoice = {
        id: randomUUID(),
        amount: input.amount,
        referenceId: input.referenceId,
        taxBuyer: input.taxBuyer ?? null,
        taxReceipt: input.taxReceipt ?? true,
      };

      data.invoices.set(invoice.id, invoice);

      return { ...invoice, payment: { qrImage: null, shortUrl: null, links: [] } };
    },
  };
};

export const fakeEbarimt = (org: string) => {
  const data = dataOf(org);

  return {
    receipts: async ({ referenceId }: { referenceId?: string }) => ({
      data: data.receipts.filter((receipt) => receipt.referenceId === referenceId).toReversed(),
    }),
    setBuyer: async ({
      invoiceId,
      ...change
    }: {
      invoiceId: string;
      taxBuyer?: TaxBuyer;
      taxReceipt?: boolean;
    }) => {
      const invoice = invoiceOf(data, invoiceId);

      data.invoices.set(invoiceId, {
        ...invoice,
        taxBuyer: change.taxBuyer ?? invoice.taxBuyer,
        taxReceipt: change.taxReceipt ?? invoice.taxReceipt,
      });

      return { ok: true as const };
    },
    sync: async ({ invoiceId }: { invoiceId: string }) => {
      invoiceOf(data, invoiceId);

      return { ok: true as const };
    },
  };
};

export const coreInvoice = (org: string, id: string) => dataOf(org).invoices.get(id);

/** Core issued a receipt for the invoice, as its eBarimt sync does once it is paid. */
export const issueReceipt = (org: string, invoiceId: string, fields: Partial<FakeReceipt> = {}) => {
  const data = dataOf(org);
  const invoice = invoiceOf(data, invoiceId);
  const now = new Date().toISOString();

  const receipt: FakeReceipt = {
    id: randomUUID(),
    invoiceId,
    referenceId: invoice.referenceId,
    kind: 'put',
    status: 'success',
    buyerType: invoice.taxBuyer?.companyNo ? 'B2B_RECEIPT' : 'B2C_RECEIPT',
    customerTin: null,
    customerName: null,
    consumerNo: invoice.taxBuyer?.consumerNo ?? null,
    totalAmount: invoice.amount,
    totalVat: Math.round(invoice.amount / 11),
    totalCityTax: 0,
    billId: `BILL-${data.receipts.length + 1}`,
    billDate: now,
    lottery: 'AA 12345678',
    qrData: 'qr',
    error: null,
    inactiveAt: null,
    createdAt: now,
    ...fields,
  };

  data.receipts.push(receipt);

  return receipt;
};
