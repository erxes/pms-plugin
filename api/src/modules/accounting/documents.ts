import type { accountingPostings, FolioPosting } from '#/db/schema/accounting.ts';
import type { folioItems } from '#/db/schema/folios.ts';
import { majorAmount } from '#/lib/money.ts';
import type { Place } from '#/modules/stock/places.ts';
import {
  type FolioPaymentRow,
  type FolioRow,
  SYSTEM_SOURCES,
} from '#/modules/folios/models/model.ts';

type Entry = typeof accountingPostings.$inferSelect;

export type Posting = Pick<Entry, 'docType' | 'docId' | 'operation' | 'document'>;

type Header = Omit<FolioPosting, 'date' | 'lines' | 'payments'>;

/** A charge, with where its goods left core's stock when it sells goods. */
type Charge = Pick<
  typeof folioItems.$inferSelect,
  'amount' | 'quantity' | 'productId' | 'kind' | 'sourceType' | 'serviceDate' | 'taxAmount'
> &
  Place & {
    goods: boolean;
    /** Off a reservation's room price: a check's discount has the same kind and source. */
    roomDiscount: boolean;
  };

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
  const kind = item.sourceType === SYSTEM_SOURCES.checkLine ? 'restaurant' : item.kind;

  return {
    kind,
    // Goods name their product whatever the charge's kind, so Accounting books their cost.
    productId: item.kind === 'service' || item.goods ? item.productId : null,
    count: item.quantity,
    unitPrice: Math.max(0, amount) / item.quantity,
    discount: Math.max(0, -amount),
    amount,
    hasVat: item.taxAmount !== 0,
    // City tax is on lodging alone, less its discount; VAT is on every taxed line.
    hasCtax: (kind === 'room' || item.roomDiscount) && item.taxAmount !== 0,
    // Goods sell at the place they left, both fields as one pair; the rest takes the rule's.
    ...(item.goods ? { branchId: item.branchId, departmentId: item.departmentId } : {}),
  };
};

/**
 * Each day's gross sales on their service date, one voucher a day, split only at Accounting's
 * document limit. PMS moves the goods in core itself; Accounting values them and moves none.
 */
export const salesOf = (folioId: string, header: Header, items: Charge[]): Posting[] =>
  [...Map.groupBy(items, (item) => item.serviceDate)].flatMap(([day, charges]) =>
    Array.from({ length: Math.ceil(charges.length / 2000) }, (_, page) => ({
      docId: `${folioId}:${day}${page ? `:${page + 1}` : ''}`,
      docType: 'folio_day',
      operation: 'sales',
      document: {
        ...header,
        date: `${day}T00:00:00.000Z`,
        lines: charges
          .slice(page * 2000, (page + 1) * 2000)
          .map((item) => saleLine(item, header.currency)),
      },
    })),
  );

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
          // A refund from before `refundedAt` was kept takes the payment's last change.
          date: (payment.refundedAt ?? payment.updatedAt).toISOString(),
          payments: money(refunded, paid.currency),
        },
      });
    }
  }

  return docs;
};
