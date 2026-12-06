import { randomUUID } from 'node:crypto';
import type { EbarimtReceipt, TaxBuyer } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

// Core's payment invoices and eBarimt receipts, in memory for fake-core.ts.

export interface FakeInvoice {
  id: string;
  amount: number;
  referenceType: string | null;
  referenceId: string;
  taxBuyer: TaxBuyer | null;
  taxReceipt: boolean;
  paid?: boolean;
  refunded?: number;
  cancelled?: boolean;
  expiresInMinutes: number | null;
  gatewayId: string | null;
  ebarimtId: string | null;
  // Set on a payment recorded as taken: how it was taken, and each method's share of a split.
  method?: string;
  methodSplit?: { method: string; amount: number }[] | null;
  metadata?: Record<string, unknown>;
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

export interface PaymentData {
  invoices: Map<string, FakeInvoice>;
  keyed: Map<string, FakeInvoice>;
  receipts: FakeReceipt[];
  emailed: { id: string; to: string }[];
  // The invoices whose receipt core was asked to send again.
  synced: string[];
}

const orgs = new Map<string, PaymentData>();

export const dataOf = (org: string) => {
  const known = orgs.get(org);

  if (known) return known;

  const data: PaymentData = {
    invoices: new Map(),
    keyed: new Map(),
    receipts: [],
    emailed: [],
    synced: [],
  };

  orgs.set(org, data);

  return data;
};

const missing = () => new ORPCError('NOT_FOUND', { status: 404 });

export const invoiceOf = (data: PaymentData, id: string) => {
  const invoice = data.invoices.get(id);

  if (!invoice) throw missing();

  return invoice;
};

/** A receipt core prints or emails: issued, still in force and the organisation's. */
const printable = (data: PaymentData, id: string) => {
  const receipt = data.receipts.find((known) => known.id === id);

  if (!receipt) throw missing();

  if (receipt.kind !== 'put' || receipt.status !== 'success' || receipt.inactiveAt) {
    throw new ORPCError('RECEIPT_NOT_PRINTABLE', { status: 409 });
  }

  return receipt;
};

const refusals = new Map<string, string>();

/**
 * Core refuses the organisation's next invoices and recorded payments with `message`, as when its
 * gateway or eBarimt does; null takes the refusal back.
 */
export const refuseInvoices = (org: string, message: string | null) => {
  if (message === null) refusals.delete(org);
  else refusals.set(org, message);
};

export const refusalOf = (org: string) => refusals.get(org);

const holds = new Map<string, { waiting: number; open: Promise<void>; release: () => void }>();

/**
 * Core answers none of the organisation's next `calls` invoice requests until all of them have
 * come in, as when its gateway is slow, so they all race.
 */
export const holdInvoices = (org: string, calls: number) => {
  const { promise, resolve } = Promise.withResolvers<void>();

  holds.set(org, { waiting: calls, open: promise, release: resolve });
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

/** Core's gateways: two QPay accounts and Stripe on, StorePay off. */
export const FAKE_GATEWAYS = [
  { id: 'qpay-1', key: 'qpay', name: 'Hotel LLC', integrationName: 'QPay', pays: 'bank-qr' },
  { id: 'qpay-2', key: 'qpay', name: 'Owner', integrationName: 'QPay', pays: 'bank-qr' },
  { id: 'stripe-1', key: 'stripe', name: 'Cards', integrationName: 'Stripe', pays: 'card-wallet' },
].map((gateway) => ({ ...gateway, status: 'active', settings: {}, createdAt: '2026-01-01' }));

const OFF_GATEWAY = {
  id: 'storepay-1',
  key: 'storepay',
  name: 'Installments',
  integrationName: 'StorePay',
  pays: 'installments',
  status: 'disabled',
  settings: {},
  createdAt: '2026-01-01',
};

const dropped = new Map<string, string[]>();

/** The organisation deletes gateway `id` in core. */
export const dropGateway = (org: string, id: string) => {
  dropped.set(org, [...(dropped.get(org) ?? []), id]);
};

export const fakePayments = (org: string) => {
  const data = dataOf(org);

  return {
    gateways: async () => ({
      data: [...FAKE_GATEWAYS, OFF_GATEWAY].filter(({ id }) => !dropped.get(org)?.includes(id)),
    }),
    createInvoice: async (input: {
      amount: number;
      referenceType?: string;
      referenceId: string;
      dedupeKey?: string;
      taxBuyer?: TaxBuyer;
      taxReceipt?: boolean;
      expiresInMinutes?: number;
      gatewayId?: string;
      ebarimtId?: string;
    }) => {
      await awaitHold(org);

      const refusal = refusals.get(org);

      // Core's client marks a refusal its contract declares as defined.
      if (refusal) {
        throw new ORPCError('GATEWAY_REFUSED', { status: 400, message: refusal, defined: true });
      }

      // Core refuses a receipt on a config that is turned off, so none goes missing unseen.
      const config = ebarimtConfigsOf(org).find(({ id }) => id === input.ebarimtId);

      if (config?.status === 'disabled' && input.taxReceipt !== false) {
        throw new ORPCError('EBARIMT_CONFIG_OFF', {
          status: 400,
          message: `${config.name} is turned off`,
          defined: true,
        });
      }

      // Core stores the first invoice of a dedupe key and answers every later call with it.
      const known = input.dedupeKey ? data.keyed.get(input.dedupeKey) : undefined;

      const invoice = known ?? {
        id: randomUUID(),
        amount: input.amount,
        referenceType: input.referenceType ?? null,
        referenceId: input.referenceId,
        taxBuyer: input.taxBuyer ?? null,
        taxReceipt: input.taxReceipt ?? true,
        expiresInMinutes: input.expiresInMinutes ?? null,
        gatewayId: input.gatewayId ?? null,
        ebarimtId: input.ebarimtId ?? null,
      };

      data.invoices.set(invoice.id, invoice);

      if (input.dedupeKey) data.keyed.set(input.dedupeKey, invoice);

      await new Promise((resolve) => setTimeout(resolve, 20));

      return shown(invoice);
    },
    getInvoice: async ({ id }: { id: string }) => shown(invoiceOf(data, id)),
    // Core cancels only what is still waiting to be paid.
    cancelInvoice: async ({ id }: { id: string }) => {
      const invoice = invoiceOf(data, id);

      if (invoice.paid) throw new ORPCError('WRONG_STATUS', { status: 409 });

      invoice.cancelled = true;

      return shown(invoice);
    },
    // Core's invoices of one record, newest first, on one page.
    invoices: async ({ referenceId }: { referenceId?: string }) => ({
      data: [...data.invoices.values()]
        .filter((invoice) => invoice.referenceId === referenceId)
        .toReversed()
        .map(shown),
      pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
    }),
  };
};

const statusOf = (invoice: FakeInvoice) => {
  if (invoice.paid) return invoice.refunded === invoice.amount ? 'refunded' : 'paid';

  return invoice.cancelled ? 'cancelled' : 'pending';
};

export const shown = (invoice: FakeInvoice) => ({
  ...invoice,
  metadata: invoice.metadata ?? {},
  status: statusOf(invoice),
  paidAmount: invoice.paid ? invoice.amount : null,
  refundedAmount: invoice.refunded ?? 0,
  expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
  payment: { qrImage: null, shortUrl: null, links: [] },
});

/** The guest pays an invoice in core; deliver `core.payment.paid` to tell the plugin. */
export const payInvoice = (org: string, id: string) => {
  invoiceOf(dataOf(org), id).paid = true;
};

/** Core's eBarimt configs: the default one on, a branch's off. */
const FAKE_EBARIMT_CONFIGS = [
  { id: 'ebarimt-1', name: 'Hotel LLC', isDefault: true, status: 'active' },
  { id: 'ebarimt-2', name: 'Branch', isDefault: false, status: 'disabled' },
].map((config) => ({
  ...config,
  posApiUrl: 'http://posapi.test',
  companyName: config.name,
  merchantTin: '1234567',
  posNo: '1',
  districtCode: '01',
  branchNo: '001',
  vatPercent: 10,
  cityTaxPercent: 1,
  classificationCode: '',
  rules: [],
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
}));

const configs = new Map<string, typeof FAKE_EBARIMT_CONFIGS>();

/** Replaces the organisation's eBarimt configs in core; none given puts the usual ones back. */
export const setEbarimtConfigs = (org: string, ids?: string[]) => {
  if (ids)
    configs.set(
      org,
      FAKE_EBARIMT_CONFIGS.filter((config) => ids.includes(config.id)),
    );
  else configs.delete(org);
};

export const ebarimtConfigsOf = (org: string) => configs.get(org) ?? FAKE_EBARIMT_CONFIGS;

export const fakeEbarimt = (org: string) => {
  const data = dataOf(org);

  return {
    configs: async () => ({ data: ebarimtConfigsOf(org) }),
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
      data.synced.push(invoiceId);

      return { ok: true as const };
    },
    printReceipt: async ({ id }: { id: string }) => {
      const receipt = printable(data, id);

      return { paperSize: '80mm' as const, html: `<html><body>${receipt.billId}</body></html>` };
    },
    emailReceipt: async ({ id, to }: { id: string; to: string }) => {
      printable(data, id);
      data.emailed.push({ id, to });

      return { ok: true as const };
    },
  };
};

/** The receipts core emailed, and to whom. */
export const emailedReceipts = (org: string) => dataOf(org).emailed;

/** The invoices whose receipt core was asked to send again, in order. */
export const syncedInvoices = (org: string) => dataOf(org).synced;

export const coreInvoice = (org: string, id: string) => dataOf(org).invoices.get(id);

/** The organisation's invoices in core recorded under `referenceType`. */
export const invoicesOf = (org: string, referenceType: string) =>
  [...dataOf(org).invoices.values()].filter((invoice) => invoice.referenceType === referenceType);

/** The organisation's invoices a payer could still pay in core. */
export const payableInvoices = (org: string) =>
  [...dataOf(org).invoices.values()].filter((invoice) => !invoice.paid && !invoice.cancelled);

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
