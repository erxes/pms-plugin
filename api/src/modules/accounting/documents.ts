import type { accountingPostings, FolioPosting } from '#/db/schema/accounting.ts';
import type { folioItems } from '#/db/schema/folios.ts';
import { majorAmount } from '#/lib/money.ts';
import {
  type FolioPaymentRow,
  type FolioRow,
  SYSTEM_SOURCES,
} from '#/modules/folios/models/model.ts';

type Entry = typeof accountingPostings.$inferSelect;

export type Posting = Pick<Entry, 'docType' | 'docId' | 'operation' | 'document'>;

type Header = Omit<FolioPosting, 'date' | 'lines' | 'payments'>;

type Charge = Pick<
  typeof folioItems.$inferSelect,
  | 'amount'
  | 'quantity'
  | 'productId'
  | 'kind'
  | 'sourceType'
  | 'serviceDate'
  | 'taxAmount'
  | 'keepsStock'
>;

export const postingHeader = (
  folio: FolioRow,
  reservation: { customerId: string | null; companyId: string | null } | undefined,
): Header => ({
  number: folio.number,
  currency: folio.currency,
  parents: [
    folio.propertyId,
    ...(folio.groupId ? [folio.groupId] : []),
    ...(folio.reservationId ? [folio.reservationId] : []),
    folio.id,
  ],
  ...(folio.payerId
    ? { customerId: folio.payerId, customerType: 'customer' }
    : reservation?.companyId
      ? { customerId: reservation.companyId, customerType: 'company' }
      : reservation?.customerId && {
          customerId: reservation.customerId,
          customerType: 'customer',
        }),
});

const saleLine = (item: Charge, currency: string) => {
  const amount = majorAmount(item.amount, currency);

  return {
    kind: item.sourceType === SYSTEM_SOURCES.checkLine ? 'restaurant' : item.kind,
    productId: item.kind === 'service' ? item.productId : null,
    count: item.quantity,
    unitPrice: Math.max(0, amount) / item.quantity,
    discount: Math.max(0, -amount),
    amount,
    hasVat: item.taxAmount !== 0,
    hasCtax: item.taxAmount !== 0,
  };
};

/** One voucher's charges, split only at Accounting's document limit. */
const pagesOf = (
  docId: string,
  header: Header,
  day: string,
  charges: Charge[],
  keepsStock: boolean,
): Posting[] =>
  Array.from({ length: Math.ceil(charges.length / 2000) }, (_, page) => ({
    docId: `${docId}${page ? `:${page + 1}` : ''}`,
    docType: 'folio_day',
    operation: 'sales',
    document: {
      ...header,
      date: `${day}T00:00:00.000Z`,
      ...(keepsStock ? { keepsStock: true as const } : {}),
      lines: charges
        .slice(page * 2000, (page + 1) * 2000)
        .map((item) => saleLine(item, header.currency)),
    },
  }));

/**
 * Each day's gross sales on their service date. PMS keeps the stock of what it sells in core, so
 * those vouchers say `keepsStock` and Accounting moves none of their goods. Charges from before it
 * did (`keepsStock` false) keep the day's voucher as it was; on such a day, the rest go on a
 * `:kept` voucher of their own.
 */
export const salesOf = (folioId: string, header: Header, items: Charge[]): Posting[] =>
  [...Map.groupBy(items, (item) => item.serviceDate)].flatMap(([day, charges]) => {
    const docId = `${folioId}:${day}`;
    const kept = charges.filter((item) => item.keepsStock);
    const before = charges.filter((item) => !item.keepsStock);

    if (!before.length) return pagesOf(docId, header, day, kept, true);

    return [
      ...pagesOf(docId, header, day, before, false),
      ...pagesOf(`${docId}:kept`, header, day, kept, true),
    ];
  });

/** Refunds keep their own date and voucher. The refund id ends in the cumulative minor amount. */
const refundedBefore = (previous: Posting[]) => {
  const totals = new Map<string, number>();

  for (const { docType, docId } of previous) {
    if (docType !== 'folio_refund') continue;

    const split = docId.lastIndexOf(':');
    const id = docId.slice(0, split);

    totals.set(id, Math.max(totals.get(id) ?? 0, Number(docId.slice(split + 1))));
  }

  return totals;
};

export const paymentsOf = (
  header: Header,
  payments: FolioPaymentRow[],
  previous: Posting[],
): Posting[] => {
  const dates = new Map(
    previous
      .filter((row) => row.docType === 'folio_payment')
      .map((row) => [row.docId, row.document?.date]),
  );

  const refunds = refundedBefore(previous);
  const docs: Posting[] = [];

  for (const payment of payments) {
    // Foreign cash is booked in the currency the guest paid, with the change back in ours.
    const paid =
      payment.currency && payment.foreignAmount !== null
        ? {
            currency: payment.currency,
            amount: payment.foreignAmount,
            refunded: payment.foreignRefunded,
          }
        : {
            currency: header.currency,
            amount: payment.paidAmount,
            refunded: payment.refundedAmount,
          };

    const money = (minor: number, currency: string) => [
      { type: payment.method, amount: majorAmount(minor, currency) },
    ];

    if (payment.paidAmount > 0) {
      const date =
        dates.get(payment.id) ??
        (payment.method === 'invoice' ? payment.updatedAt : payment.createdAt).toISOString();

      docs.push({
        docType: 'folio_payment',
        docId: payment.id,
        operation: 'advanceIn',
        document: {
          ...header,
          currency: paid.currency,
          date,
          payments: money(paid.amount, paid.currency),
        },
      });

      if (payment.changeGiven > 0) {
        docs.push({
          docType: 'folio_payment',
          docId: payment.id,
          operation: 'advanceOut',
          document: { ...header, date, payments: money(payment.changeGiven, header.currency) },
        });
      }
    }

    const refunded = paid.refunded - (refunds.get(payment.id) ?? 0);

    if (refunded > 0) {
      docs.push({
        docType: 'folio_refund',
        docId: `${payment.id}:${paid.refunded}`,
        operation: 'advanceOut',
        document: {
          ...header,
          currency: paid.currency,
          date: payment.updatedAt.toISOString(),
          payments: money(refunded, paid.currency),
        },
      });
    }
  }

  return docs;
};
