import type { Invoice } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { websiteBookings } from '#/db/schema/website.ts';
import { daysBetween } from '#/lib/dates.ts';
import { folioOfReservation } from '#/modules/folios/models/model.ts';
import { totalOf } from '#/modules/folios/services/balances.ts';
import {
  createFolioInvoice,
  invoiceKey,
  payable,
  saveInvoice,
  syncInvoice,
} from '#/modules/folios/services/invoices.ts';
import { paymentChoiceOf, routeInvoice } from '#/modules/folios/services/gateways.ts';
import { assertMethodOn } from '#/modules/folios/services/record.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { cancelReservation } from '#/modules/reservations/procedures/lifecycle.ts';
import { CANCELLED_ONLINE } from '#/modules/reservations/rules/cancelled.ts';
import {
  penaltyOf,
  reservationColumns,
  type ReservationRow,
} from '#/modules/reservations/models/model.ts';
import { Short } from '#/lib/validation.ts';
import { propertyFor } from './catalog.ts';
import { BookingCode, hashOf } from '../services/codes.ts';
import { hideCoreRefusal } from '../rules/own.ts';
import { site, siteCallsCore, type Site } from '../middleware/site.ts';
import { fail } from '#/lib/errors.ts';

export const PublicReservation = z.object({
  number: z.string(),
  status: z.string(),
  propertyId: z.string(),
  roomTypeId: z.string(),
  ratePlanId: z.string(),
  checkIn: z.string(),
  checkOut: z.string(),
  adults: z.int(),
  children: z.int(),
  specialRequests: z.string(),
  currency: z.string(),
  nights: z.array(z.object({ date: z.string(), price: z.int() })),
  totalAmount: z.int(),
  depositAmount: z.int(),
  paid: z.int(),
  heldUntil: z.iso.datetime().nullable(),
  cancellationPolicy: z.array(z.object({ withinDays: z.int(), penaltyPercent: z.int() })),
  cancellationFee: z.int().nullable(),
});

const feeIfCancelledNow = async (tx: Tx, orgId: string, reservation: ReservationRow) => {
  if (reservation.status === 'pending') return 0;

  if (reservation.status !== 'confirmed') return null;

  const property = await loadProperty(tx, reservation.propertyId);
  const { today } = await rulesFor(tx, property);

  return penaltyOf(
    reservation.cancellationPolicy,
    daysBetween(today, reservation.checkIn),
    reservation.totalAmount,
  );
};

/** What the hotel holds of the guest's money: paid, less what was given back. */
const kept = (total: { paid: number; refunded: number }) => total.paid - total.refunded;

const paidOn = async (tx: Tx, reservationId: string) => {
  const folio = await folioOfReservation(tx, reservationId);

  return folio ? kept(await totalOf(tx, folio.id)) : 0;
};

/** What a website booking is paid up to: its deposit while pending, the whole stay once confirmed. */
const targetOf = (reservation: ReservationRow) =>
  reservation.status === 'pending' ? reservation.depositAmount : reservation.totalAmount;

/** What the booking owes now, by the same rule `/pay` asks it by. */
export const owedNow = async (tx: Tx, reservation: ReservationRow) =>
  Math.max(0, targetOf(reservation) - (await paidOn(tx, reservation.id)));

export const shownReservation = async (tx: Tx, orgId: string, reservation: ReservationRow) => ({
  ...reservation,
  nights: reservation.price.nights,
  heldUntil: reservation.heldUntil?.toISOString() ?? null,
  paid: await paidOn(tx, reservation.id),
  cancellationFee: await feeIfCancelledNow(tx, orgId, reservation),
});

const Lookup = z.object({
  code: BookingCode,
  email: z.email().max(254),
});

const notFound = () =>
  fail('NOT_FOUND', 'No booking with that code and email', { record: 'booking' });

/** A website booking, found only with its code and the email typed when booking. */
const reservationOf = async (
  tx: Tx,
  current: Site,
  lookup: z.infer<typeof Lookup>,
  lock = true,
) => {
  const query = tx
    .select(reservationColumns)
    .from(reservations)
    .innerJoin(websiteBookings, eq(websiteBookings.reservationId, reservations.id))
    .where(
      and(
        eq(websiteBookings.codeHash, hashOf(lookup.code)),
        eq(websiteBookings.email, lookup.email.trim().toLowerCase()),
      ),
    );

  const [row] = await (lock ? query.for('update', { of: reservations }) : query);

  if (!row) throw notFound();

  await propertyFor(tx, current, row.propertyId).catch(() => {
    throw notFound();
  });

  return row;
};

const lookUp = site('booking')
  .route({
    method: 'POST',
    path: '/reservations/lookup',
    tags: ['Booking'],
    summary: 'Find a booking by its code and the email it was made with',
  })
  .input(Lookup)
  .output(PublicReservation)
  .handler(async ({ input, context: { tx, site: current } }) =>
    shownReservation(tx, current.orgId, await reservationOf(tx, current, input, false)),
  );

/** Cancels a guest's own booking, charging what its rate plan says. */
export const cancelOnline = async (
  tx: Tx,
  member: PluginMember,
  reservation: ReservationRow,
  reason: string,
) =>
  shownReservation(
    tx,
    member.orgId,
    await cancelReservation(tx, member, {
      id: reservation.id,
      reason: reason || CANCELLED_ONLINE,
      waiveFee: false,
    }),
  );

const cancel = site('booking', true)
  .route({
    method: 'POST',
    path: '/reservations/cancel',
    tags: ['Booking'],
    summary: 'Cancel a booking, charging what its rate plan says',
  })
  .input(Lookup.extend({ reason: Short.default('') }))
  .output(PublicReservation)
  .handler(async ({ input, context: { tx, site: current, member } }) =>
    cancelOnline(tx, member, await reservationOf(tx, current, input), input.reason),
  );

export const Payment = z.object({
  amount: z.int(),
  expiresAt: z.string(),
  /** The text a QR code shows, for a site to draw when the gateway sends no image. */
  qrText: z.string().nullable(),
  qrImage: z.string().nullable(),
  shortUrl: z.string().nullable(),
  links: z.array(z.object({ name: z.string(), logo: z.string().nullable(), link: z.string() })),
});

const INVOICE_MINUTES = 30;

/** The pending invoice the folio already has for `amount`, asked for in the last half hour. */
export const recentInvoiceOf = async (tx: Tx, folioId: string, amount: number) => {
  const [open] = await tx
    .select({ invoiceId: folioPayments.invoiceId })
    .from(folioPayments)
    .where(
      and(
        eq(folioPayments.folioId, folioId),
        eq(folioPayments.status, 'pending'),
        eq(folioPayments.amount, amount),
        sql`${folioPayments.createdAt} > now() - make_interval(mins => ${INVOICE_MINUTES})`,
      ),
    )
    .orderBy(desc(folioPayments.createdAt))
    .limit(1);

  return open?.invoiceId ?? null;
};

/** How long an invoice may stay payable: never past the time the room is kept. */
const minutesToPay = (reservation: ReservationRow) => {
  if (reservation.status !== 'pending') return INVOICE_MINUTES;

  const left = reservation.heldUntil
    ? Math.floor((reservation.heldUntil.getTime() - Date.now()) / 60_000)
    : 0;

  if (left < 1) {
    throw fail('HOLD_GONE', 'The room is no longer kept for this booking: book again');
  }

  return Math.min(left, INVOICE_MINUTES);
};

/** What the booking still owes: the deposit while pending, the rest once confirmed. */
const dueOnline = async (tx: Tx, member: PluginMember, reservation: ReservationRow) => {
  if (reservation.status !== 'pending' && reservation.status !== 'confirmed') {
    throw fail('WRONG_STATUS', `This booking is ${reservation.status}`, {
      status: reservation.status,
    });
  }

  await assertMethodOn(tx, reservation.propertyId, 'invoice');

  const expiresInMinutes = minutesToPay(reservation);
  const folio = await folioOfReservation(tx, reservation.id);

  if (!folio) throw fail('NO_FOLIO', 'This booking has no folio');

  const amount = targetOf(reservation) - kept(await totalOf(tx, folio.id));

  if (amount < 1) throw fail('NOTHING_DUE', 'Nothing is due', { due: 0 });

  return {
    folio,
    amount,
    expiresInMinutes,
    invoiceId: await recentInvoiceOf(tx, folio.id, amount),
    dedupeKey: await invoiceKey(tx, folio, amount),
    choice: await paymentChoiceOf(tx, folio.propertyId),
  };
};

const pendingInvoice = async (orgId: string, invoiceId: string | null) => {
  if (!invoiceId) return null;

  const invoice = await core
    .forOrg(orgId)
    .payments.getInvoice({ id: invoiceId })
    .catch(hideCoreRefusal);

  return invoice.status === 'pending' ? invoice : null;
};

/** A guest pays online only by a QR code to scan or a link to open. */
const payableOnline = ({ payment }: Invoice) =>
  !!(payment.qrText || payment.qrImage || payment.shortUrl || payment.links.length);

/**
 * The gateway gave nothing a guest can pay by online, as a bank transfer or a push to a phone:
 * the invoice is cancelled, so nothing waits on the folio and the next press is a new attempt,
 * and the site says so.
 */
const refuseOffline = async (orgId: string, invoice: Invoice): Promise<never> => {
  if (invoice.status === 'pending') {
    const cancelled = await core
      .forOrg(orgId)
      .payments.cancelInvoice({ id: invoice.id })
      .catch(hideCoreRefusal);

    await syncInvoice(orgId, cancelled);
  }

  throw fail('NO_ONLINE_PAYMENT', 'This property takes no online payment: contact the hotel');
};

/** What a folio is asked to take online, with the invoice it may already have for it. */
export type OnlineDue = Awaited<ReturnType<typeof dueOnline>>;

/**
 * An invoice for what is due on a folio: the pending one it already has, or a new one. Core is
 * called with no transaction open; presses of pay at once share a dedupe key, so core answers
 * them all with one invoice.
 */
export const payDue = async (member: PluginMember, dueOf: (tx: Tx) => Promise<OnlineDue>) => {
  const due = await withOrg(member.orgId, dueOf);

  const shown = (invoice: Invoice) => ({
    amount: due.amount,
    qrText: invoice.payment.qrText,
    ...payable(invoice),
  });

  const open = await pendingInvoice(member.orgId, due.invoiceId);

  if (open) return shown(open);

  const route = await routeInvoice(member.orgId, due.choice).catch(hideCoreRefusal);

  const invoice = await createFolioInvoice(member.orgId, due.folio, {
    ...route,
    amount: due.amount,
    expiresInMinutes: due.expiresInMinutes,
    dedupeKey: due.dedupeKey,
  }).catch(hideCoreRefusal);

  await withOrg(member.orgId, (tx) => saveInvoice(tx, member, due.folio.id, invoice));

  if (!payableOnline(invoice)) await refuseOffline(member.orgId, invoice);

  return shown(invoice);
};

/** An invoice for what the booking still owes. */
export const payOnline = (member: PluginMember, bookingOf: (tx: Tx) => Promise<ReservationRow>) =>
  payDue(member, async (tx) => dueOnline(tx, member, await bookingOf(tx)));

const pay = siteCallsCore('booking')
  .route({
    method: 'POST',
    path: '/reservations/pay',
    tags: ['Booking'],
    summary: 'Get a payment invoice (QR code or links) for what a booking still owes',
  })
  .input(Lookup)
  .output(Payment)
  .handler(({ input, context: { site: current, member } }) =>
    payOnline(member, (tx) => reservationOf(tx, current, input)),
  );

export const websiteReservations = { lookup: lookUp, cancel, pay };
