import { and, count, eq, inArray, isNull, notInArray, notLike, or, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { accountingPostings } from '#/db/schema/accounting.ts';
import { checks } from '#/db/schema/checks.ts';
import { folioItems, folioPayments, folioRefunds, folios } from '#/db/schema/folios.ts';
import { guestOrders } from '#/db/schema/guestOrders.ts';
import { outletItems, outlets } from '#/db/schema/restaurant.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { reservationGuests, reservations, stayRooms, stays } from '#/db/schema/reservations.ts';
import { serviceOrders, services } from '#/db/schema/services.ts';
import { tableBookings } from '#/db/schema/tableBookings.ts';
import { websiteBookings } from '#/db/schema/website.ts';
import { fail } from '#/lib/errors.ts';
import { SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';
import { IMPORTED_KEY } from '#/modules/reservations/services/imported.ts';
import { hasDrawerHistory } from './guards.ts';

// What `reservation.import` writes: its reservations and payments carry `import:` keys, its
// charges are `import` lines or the room nights the system posts for them.
const IMPORTED = `${IMPORTED_KEY}%`;
const IMPORTED_CHARGES = ['import', SYSTEM_SOURCES.roomNight];

const total = async (rows: PromiseLike<{ value: number }[]>) => (await rows)[0]?.value ?? 0;

/**
 * Refuses a property the hotel has used in this system: a reservation, payment or charge
 * a member made here, a folio of its own, or a restaurant or service order. Only what the
 * import brought in may be thrown away.
 */
export const assertOnlyImported = async (tx: Tx, property: { id: string; name: string }) => {
  const ofProperty = tx
    .select({ id: folios.id })
    .from(folios)
    .where(eq(folios.propertyId, property.id));

  const made = await total(
    tx
      .select({ value: count() })
      .from(reservations)
      .where(
        and(
          eq(reservations.propertyId, property.id),
          or(isNull(reservations.idempotencyKey), notLike(reservations.idempotencyKey, IMPORTED)),
        ),
      ),
  );

  const refunded = tx.select({ id: folioRefunds.paymentId }).from(folioRefunds);

  const payments = await total(
    tx
      .select({ value: count() })
      .from(folioPayments)
      .where(
        and(
          inArray(folioPayments.folioId, ofProperty),
          or(
            isNull(folioPayments.idempotencyKey),
            notLike(folioPayments.idempotencyKey, IMPORTED),
            inArray(folioPayments.id, refunded),
          ),
        ),
      ),
  );

  const charges = await total(
    tx
      .select({ value: count() })
      .from(folioItems)
      .where(
        and(
          inArray(folioItems.folioId, ofProperty),
          or(isNull(folioItems.sourceType), notInArray(folioItems.sourceType, IMPORTED_CHARGES)),
        ),
      ),
  );

  const orders =
    (await total(
      tx
        .select({ value: count() })
        .from(folios)
        .where(and(eq(folios.propertyId, property.id), isNull(folios.reservationId))),
    )) +
    (await total(
      tx.select({ value: count() }).from(checks).where(eq(checks.propertyId, property.id)),
    )) +
    (await total(
      tx
        .select({ value: count() })
        .from(serviceOrders)
        .where(eq(serviceOrders.propertyId, property.id)),
    )) +
    (await total(
      tx
        .select({ value: count() })
        .from(tableBookings)
        .where(eq(tableBookings.propertyId, property.id)),
    )) +
    (await total(
      tx
        .select({ value: count() })
        .from(guestOrders)
        .where(eq(guestOrders.propertyId, property.id)),
    ));

  if (made || payments || charges || orders || (await hasDrawerHistory(tx, property.id))) {
    throw fail(
      'PROPERTY_NOT_IMPORTED',
      `${property.name} has records made here, not imported: archive it instead`,
      { reservations: made, payments, charges, orders },
    );
  }
};

/** The core products the property's room types, services and menu stand on. */
export const productsOf = async (tx: Tx, propertyId: string) => {
  const ofOutlets = tx
    .select({ id: outlets.id })
    .from(outlets)
    .where(eq(outlets.propertyId, propertyId));

  const rows = [
    ...(await tx
      .select({ id: roomTypes.productId })
      .from(roomTypes)
      .where(eq(roomTypes.propertyId, propertyId))),
    ...(await tx
      .select({ id: services.productId })
      .from(services)
      .where(eq(services.propertyId, propertyId))),
    ...(await tx
      .select({ id: outletItems.productId })
      .from(outletItems)
      .where(inArray(outletItems.outletId, ofOutlets))),
  ];

  return [...new Set(rows.flatMap(({ id }) => id ?? []))];
};

/**
 * Deletes the imported reservations with their guests' links, stays, website codes and folios.
 * The caller has checked that nothing else is there (`assertOnlyImported`).
 */
export const removeReservations = async (tx: Tx, propertyId: string) => {
  const booked = tx
    .select({ id: reservations.id })
    .from(reservations)
    .where(eq(reservations.propertyId, propertyId));

  const billed = tx.select({ id: folios.id }).from(folios).where(eq(folios.propertyId, propertyId));
  const stayed = tx.select({ id: stays.id }).from(stays).where(eq(stays.propertyId, propertyId));

  // Backfill locks each folio before queuing it. Finish any such write before cancelling it.
  await billed.orderBy(folios.id).for('update');
  await tx
    .update(accountingPostings)
    .set({
      folioId: null,
      document: null,
      version: sql`${accountingPostings.version} + (${accountingPostings.document} is not null)::int`,
    })
    .where(inArray(accountingPostings.folioId, billed));
  await tx.delete(folioItems).where(inArray(folioItems.folioId, billed));
  await tx.delete(folioPayments).where(inArray(folioPayments.folioId, billed));
  await tx.delete(folios).where(eq(folios.propertyId, propertyId));
  await tx.delete(stayRooms).where(inArray(stayRooms.stayId, stayed));
  await tx.delete(stays).where(eq(stays.propertyId, propertyId));
  await tx.delete(reservationGuests).where(inArray(reservationGuests.reservationId, booked));
  await tx.delete(websiteBookings).where(inArray(websiteBookings.reservationId, booked));

  const removed = await tx
    .delete(reservations)
    .where(eq(reservations.propertyId, propertyId))
    .returning({ id: reservations.id });

  return removed.length;
};

/** How many reservations `removeReservations` would delete. */
export const countReservations = (tx: Tx, propertyId: string) =>
  total(
    tx.select({ value: count() }).from(reservations).where(eq(reservations.propertyId, propertyId)),
  );
