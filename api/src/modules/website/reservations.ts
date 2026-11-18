import type { Invoice } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { websiteBookings } from '#/db/schema/website.ts';
import { logger } from '#/logger.ts';
import { daysBetween } from '#/lib/dates.ts';
import { folioOfReservation, lockFolio, totalOf } from '../folios/model.ts';
import { assertMethodOn, createFolioInvoice, payable, saveInvoice } from '../folios/payments.ts';
import { loadProperty, rulesFor } from '../properties/properties.ts';
import { cancelReservation } from '../reservations/lifecycle.ts';
import { penaltyOf, reservationColumns, type ReservationRow } from '../reservations/model.ts';
import { Short } from '../shared.ts';
import { propertyFor } from './catalog.ts';
import { BookingCode, hashOf } from './codes.ts';
import { site, siteCallsCore, type Site } from './site.ts';
import { fail } from '#/errors.ts';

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
  const { today } = await rulesFor(tx, { orgId }, property);

  return penaltyOf(
    reservation.cancellationPolicy,
    daysBetween(today, reservation.checkIn),
    reservation.totalAmount,
  );
};

const paidOn = async (tx: Tx, reservationId: string) => {
  const folio = await folioOfReservation(tx, reservationId);

  return folio ? (await totalOf(tx, folio.id)).paid : 0;
};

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
  .route({ method: 'POST', path: '/reservations/lookup', tags: ['Booking'] })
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
      reason: reason || 'Cancelled by the guest on the website',
      waiveFee: false,
    }),
  );

const cancel = site('booking')
  .route({ method: 'POST', path: '/reservations/cancel', tags: ['Booking'] })
  .input(Lookup.extend({ reason: Short.default('') }))
  .output(PublicReservation)
  .handler(async ({ input, context: { tx, site: current, member } }) =>
    cancelOnline(tx, member, await reservationOf(tx, current, input), input.reason),
  );

export const Payment = z.object({
  amount: z.int(),
  expiresAt: z.string(),
  qrImage: z.string().nullable(),
  shortUrl: z.string().nullable(),
  links: z.array(z.object({ name: z.string(), logo: z.string().nullable(), link: z.string() })),
});

const INVOICE_MINUTES = 30;

/** The pending invoice the folio already has for `amount`, asked for in the last half hour. */
const recentInvoiceOf = async (tx: Tx, folioId: string, amount: number) => {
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

  await assertMethodOn(tx, member.orgId, 'invoice');

  const expiresInMinutes = minutesToPay(reservation);
  const folio = await folioOfReservation(tx, reservation.id);

  if (!folio) throw fail('NO_FOLIO', 'This booking has no folio');

  const target =
    reservation.status === 'pending' ? reservation.depositAmount : reservation.totalAmount;

  const amount = target - (await totalOf(tx, folio.id)).paid;

  if (amount < 1) throw fail('NOTHING_DUE', 'Nothing is due', { due: 0 });

  return {
    folio,
    amount,
    expiresInMinutes,
    invoiceId: await recentInvoiceOf(tx, folio.id, amount),
  };
};

const pendingInvoice = async (orgId: string, invoiceId: string | null) => {
  if (!invoiceId) return null;

  const invoice = await core.forOrg(orgId).payments.getInvoice({ id: invoiceId });

  return invoice.status === 'pending' ? invoice : null;
};

/**
 * An invoice for what the booking still owes. Core is called with no transaction open; when
 * the guest presses pay twice at once, the invoice saved first is the one both get, and the
 * other is cancelled in core (or kept as a payment if core can't cancel it).
 */
export const payOnline = async (
  member: PluginMember,
  bookingOf: (tx: Tx) => Promise<ReservationRow>,
) => {
  const due = await withOrg(member.orgId, async (tx) => dueOnline(tx, member, await bookingOf(tx)));

  const shown = (invoice: Invoice) => ({ amount: due.amount, ...payable(invoice) });
  const open = await pendingInvoice(member.orgId, due.invoiceId);

  if (open) return shown(open);

  const invoice = await createFolioInvoice(member.orgId, due.folio, {
    amount: due.amount,
    expiresInMinutes: due.expiresInMinutes,
  });

  const earlier = await withOrg(member.orgId, async (tx) => {
    await lockFolio(tx, due.folio.id);

    const other = await recentInvoiceOf(tx, due.folio.id, due.amount);

    if (!other) await saveInvoice(tx, member, due.folio.id, invoice);

    return other;
  });

  if (!earlier) return shown(invoice);

  const payments = core.forOrg(member.orgId).payments;

  try {
    await payments.cancelInvoice({ id: invoice.id });
  } catch (error) {
    logger.warn(
      { err: error, orgId: member.orgId, invoiceId: invoice.id },
      'a second invoice for one booking was not cancelled, so the folio keeps it',
    );
    await withOrg(member.orgId, (tx) => saveInvoice(tx, member, due.folio.id, invoice));

    return shown(invoice);
  }

  return shown(await payments.getInvoice({ id: earlier }));
};

const pay = siteCallsCore('booking')
  .route({ method: 'POST', path: '/reservations/pay', tags: ['Booking'] })
  .input(Lookup)
  .output(Payment)
  .handler(({ input, context: { site: current, member } }) =>
    payOnline(member, (tx) => reservationOf(tx, current, input)),
  );

export const websiteReservations = { lookup: lookUp, cancel, pay };
