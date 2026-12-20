import type { FolioDetail, Property } from '~/lib/api.ts';
import { escapeHtml } from '~/lib/html.ts';
import type { Item, Payment } from '@/folios/types/folio.ts';

type StatementItem = Pick<
  Item,
  'serviceDate' | 'description' | 'sourceType' | 'quantity' | 'taxAmount' | 'amount' | 'voidedAt'
>;

type StatementPayment = Pick<Payment, 'createdAt' | 'method' | 'paidAmount' | 'refundedAmount'>;

type StatementFolio = Pick<
  FolioDetail,
  | 'number'
  | 'name'
  | 'customerName'
  | 'groupName'
  | 'reservationNumber'
  | 'roomNumber'
  | 'checkIn'
  | 'checkOut'
  | 'totals'
> & { items: StatementItem[]; payments: StatementPayment[] };

type StatementProperty = Pick<
  Property,
  'name' | 'address' | 'city' | 'country' | 'postalCode' | 'phone' | 'email'
>;

/** How the statement says things, in the member's language and the hotel's time zone. */
export interface StatementWords {
  t: (text: string) => string;
  money: (amount: number) => string;
  /** A calendar day, `YYYY-MM-DD`. */
  day: (value: string) => string;
  /** A moment, as the API sends it. */
  moment: (value: string | Date) => string;
  chargeName: (item: StatementItem) => string;
  methodName: (method: Payment['method']) => string;
  /** When it is printed. */
  now: string;
}

const STYLE = `
@page { size: A4; margin: 14mm; }
* { box-sizing: border-box; }
body { font-family: system-ui, sans-serif; font-size: 10pt; color: #111; margin: 0; }
header { display: flex; justify-content: space-between; gap: 8mm; margin-bottom: 6mm; }
header h1 { font-size: 16pt; margin: 0 0 1mm; }
header p { margin: 0; color: #444; }
header h2 { font-size: 13pt; margin: 0; text-align: right; }
dl { display: grid; grid-template-columns: max-content 1fr max-content 1fr; gap: 1mm 4mm; margin: 0 0 6mm; }
dt { color: #555; }
dd { margin: 0; font-weight: 500; }
h3 { font-size: 11pt; margin: 5mm 0 2mm; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 1.5mm 2mm; border-bottom: 1px solid #ddd; text-align: left; vertical-align: top; }
th { font-weight: 600; color: #555; border-bottom-color: #999; }
.num { text-align: right; white-space: nowrap; }
.empty { color: #777; }
.totals { width: 50%; margin: 5mm 0 0 auto; }
.totals th { color: #111; border-bottom-color: #ddd; }
.totals tr:last-child th, .totals tr:last-child td { font-size: 12pt; font-weight: 700; border-top: 2px solid #111; border-bottom: 0; }
footer { display: flex; justify-content: space-between; margin-top: 16mm; color: #555; }
footer span { border-top: 1px solid #999; padding-top: 1mm; min-width: 60mm; }
@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } tr { break-inside: avoid; } }
`;

const cell = (text: string, numeric = false) =>
  `<td${numeric ? ' class="num"' : ''}>${escapeHtml(text)}</td>`;

const head = (labels: string[], numericFrom: number) =>
  `<tr>${labels
    .map((label, at) => `<th${at >= numericFrom ? ' class="num"' : ''}>${escapeHtml(label)}</th>`)
    .join('')}</tr>`;

const table = (labels: string[], numericFrom: number, rows: string[][], empty: string) => {
  const body = rows.length
    ? rows.map((row) => `<tr>${row.map((text, at) => cell(text, at >= numericFrom)).join('')}</tr>`)
    : [`<tr><td class="empty" colspan="${labels.length}">${escapeHtml(empty)}</td></tr>`];

  return `<table><thead>${head(labels, numericFrom)}</thead><tbody>${body.join('')}</tbody></table>`;
};

const facts = (pairs: [string, string | null | undefined][]) =>
  `<dl>${pairs
    .filter((pair): pair is [string, string] => Boolean(pair[1]))
    .map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`)
    .join('')}</dl>`;

/**
 * The guest's bill: the hotel, whose stay it is, each charge in force with its tax, each
 * payment and what is left to pay. A whole page to print, as `printPage` takes it.
 */
export const statementHtml = (
  folio: StatementFolio,
  property: StatementProperty,
  words: StatementWords,
) => {
  const { t, money, day, moment } = words;
  const charges = folio.items.filter((item) => !item.voidedAt);
  const payments = folio.payments.filter((payment) => payment.paidAmount > 0);
  const tax = charges.reduce((sum, item) => sum + item.taxAmount, 0);

  const place = [property.address, property.city, property.postalCode, property.country]
    .filter(Boolean)
    .join(', ');

  const contact = [property.phone, property.email].filter(Boolean).join(' · ');

  const number = folio.name ? `${folio.number} · ${folio.name}` : folio.number;

  const totals: [string, number][] = [
    [t('Charges'), folio.totals.charges],
    [t('Of which tax'), tax],
    [t('Paid'), folio.totals.paid],
    ...(folio.totals.refunded ? [[t('Refunded'), folio.totals.refunded] as [string, number]] : []),
    [folio.totals.balance < 0 ? t('Overpaid') : t('Balance due'), folio.totals.balance],
  ];

  const body = [
    `<header><div><h1>${escapeHtml(property.name)}</h1>`,
    place ? `<p>${escapeHtml(place)}</p>` : '',
    contact ? `<p>${escapeHtml(contact)}</p>` : '',
    `</div><h2>${escapeHtml(t('Folio statement'))}</h2></header>`,
    facts([
      [t('Folio'), number],
      [t('Guest'), folio.customerName ?? folio.groupName],
      [t('Reservation'), folio.reservationNumber],
      [t('Room'), folio.roomNumber],
      [t('Arrival'), folio.checkIn && day(folio.checkIn)],
      [t('Departure'), folio.checkOut && day(folio.checkOut)],
      [t('Printed'), words.now],
    ]),
    `<h3>${escapeHtml(t('Charges'))}</h3>`,
    table(
      [t('Date'), t('Description'), t('Quantity'), t('Tax'), t('Amount')],
      2,
      charges.map((item) => [
        day(item.serviceDate),
        words.chargeName(item),
        String(item.quantity),
        money(item.taxAmount),
        money(item.amount),
      ]),
      t('No charges yet'),
    ),
    `<h3>${escapeHtml(t('Payments'))}</h3>`,
    table(
      [t('Date'), t('Method'), t('Paid'), t('Refunded')],
      2,
      payments.map((payment) => [
        moment(payment.createdAt),
        words.methodName(payment.method),
        money(payment.paidAmount),
        payment.refundedAmount ? money(payment.refundedAmount) : '',
      ]),
      t('No payments yet'),
    ),
    `<table class="totals"><tbody>${totals
      .map(
        ([label, amount]) => `<tr><th>${escapeHtml(label)}</th>${cell(money(amount), true)}</tr>`,
      )
      .join('')}</tbody></table>`,
    `<footer><span>${escapeHtml(t('Guest signature'))}</span><span>${escapeHtml(t('Cashier'))}</span></footer>`,
  ];

  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(`${t('Folio')} ${number}`)}</title><style>${STYLE}</style></head><body>${body.join('')}</body></html>`;
};
