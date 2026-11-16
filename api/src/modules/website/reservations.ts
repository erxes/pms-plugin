import { ORPCError } from '@orpc/server';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { customers } from '#/db/schema/customers.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { daysBetween } from '#/lib/dates.ts';
import { folioOfReservation, totalOf } from '../folios/model.ts';
import { assertMethodOn, requestInvoice } from '../folios/payments.ts';
import { loadProperty, rulesFor } from '../properties/properties.ts';
import { cancelReservation } from '../reservations/lifecycle.ts';
import { penaltyOf, reservationColumns, type ReservationRow } from '../reservations/model.ts';
import { conflict, Short } from '../shared.ts';
import { propertyFor } from './catalog.ts';
import { site, siteCallsCore, type Site } from './site.ts';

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
  number: Short.min(1),
  email: z.email().max(254),
});

const notFound = () =>
  new ORPCError('NOT_FOUND', { message: 'No reservation with that number and email' });

/** The guest's reservation, found only with its number and the booker's email together. */
const reservationOf = async (tx: Tx, current: Site, lookup: z.infer<typeof Lookup>) => {
  const [row] = await tx
    .select(reservationColumns)
    .from(reservations)
    .innerJoin(customers, eq(customers.customerId, reservations.customerId))
    .where(
      and(
        eq(reservations.number, lookup.number),
        eq(sql`lower(${customers.email})`, lookup.email.toLowerCase()),
      ),
    )
    .for('update', { of: reservations });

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
    shownReservation(tx, current.orgId, await reservationOf(tx, current, input)),
  );

const cancel = siteCallsCore('booking')
  .route({ method: 'POST', path: '/reservations/cancel', tags: ['Booking'] })
  .input(Lookup.extend({ reason: Short.default('') }))
  .output(PublicReservation)
  .handler(({ input, context: { site: current, member } }) =>
    withOrg(current.orgId, async (tx) => {
      const reservation = await reservationOf(tx, current, input);

      const cancelled = await cancelReservation(tx, member, {
        id: reservation.id,
        reason: input.reason || 'Cancelled by the guest on the website',
        waiveFee: false,
      });

      return shownReservation(tx, current.orgId, cancelled);
    }),
  );

const Payment = z.object({
  amount: z.int(),
  status: z.string(),
  expiresAt: z.string().nullable(),
  qrImage: z.string().nullable(),
  shortUrl: z.string().nullable(),
  links: z.array(z.object({ name: z.string(), logo: z.string().nullable(), link: z.string() })),
});

const OPEN_INVOICE_MINUTES = 30;

const openInvoiceOf = async (orgId: string, folioId: string, amount: number) => {
  const [open] = await withOrg(orgId, (tx) =>
    tx
      .select({ invoiceId: folioPayments.invoiceId })
      .from(folioPayments)
      .where(
        and(
          eq(folioPayments.folioId, folioId),
          eq(folioPayments.status, 'pending'),
          eq(folioPayments.amount, amount),
          sql`${folioPayments.createdAt} > now() - make_interval(mins => ${OPEN_INVOICE_MINUTES})`,
        ),
      )
      .orderBy(desc(folioPayments.createdAt))
      .limit(1),
  );

  if (!open?.invoiceId) return null;

  const invoice = await core.forOrg(orgId).payments.getInvoice({ id: open.invoiceId });

  return invoice.status === 'pending' ? invoice : null;
};

const pay = siteCallsCore('booking')
  .route({ method: 'POST', path: '/reservations/pay', tags: ['Booking'] })
  .input(Lookup)
  .output(Payment)
  .handler(async ({ input, context: { site: current, member } }) => {
    const { folio, amount } = await withOrg(current.orgId, async (tx) => {
      const reservation = await reservationOf(tx, current, input);

      await assertMethodOn(tx, current.orgId, 'invoice');

      if (
        reservation.status === 'pending' &&
        !(reservation.heldUntil && reservation.heldUntil > new Date())
      ) {
        throw conflict('The room is no longer kept for this reservation: book again', {
          code: 'HOLD_GONE',
        });
      }

      if (reservation.status !== 'pending' && reservation.status !== 'confirmed') {
        throw conflict(`This reservation is ${reservation.status}`);
      }

      const owner = await folioOfReservation(tx, reservation.id);

      if (!owner) throw conflict('This reservation has no folio');

      const paid = (await totalOf(tx, owner.id)).paid;

      const target =
        reservation.status === 'pending' ? reservation.depositAmount : reservation.totalAmount;

      if (target - paid < 1) throw conflict('Nothing is due', { code: 'NOTHING_DUE' });

      return { folio: owner, amount: target - paid };
    });

    const open = await openInvoiceOf(current.orgId, folio.id, amount);

    if (open) {
      return { amount, status: 'pending', expiresAt: open.expiresAt, ...open.payment };
    }

    const asked = await requestInvoice(member, folio, {
      amount,
      expiresInMinutes: OPEN_INVOICE_MINUTES,
    });

    return asked;
  });

export const websiteReservations = { lookup: lookUp, cancel, pay };
