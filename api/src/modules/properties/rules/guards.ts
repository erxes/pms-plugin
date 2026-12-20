import { and, count, eq, gt, inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { propertySettings } from '#/db/schema/property.ts';
import { pricingRules } from '#/db/schema/pricing.ts';
import { ratePlans } from '#/db/schema/rates.ts';
import { folios } from '#/db/schema/folios.ts';
import { reservations, stays } from '#/db/schema/reservations.ts';
import { checks } from '#/db/schema/checks.ts';
import { tableBookings } from '#/db/schema/tableBookings.ts';
import { serviceOrders, services } from '#/db/schema/services.ts';
import { fail } from '#/lib/errors.ts';
import { todayIn } from '#/lib/dates.ts';

interface Place {
  id: string;
  name: string;
  currency: string;
  timezone: string;
}

const some = async (rows: PromiseLike<{ id: string }[]>) => (await rows).length > 0;

/**
 * Prices are kept as plain amounts and read in the property's currency, so a new currency would
 * turn MNT 50,000 into USD 500.00 while old reservations stay in MNT. It changes only while the
 * property has nothing priced or booked.
 */
export const assertCurrencyFree = async (tx: Tx, property: Place, currency: string) => {
  if (currency === property.currency) return;

  const used =
    (await some(
      tx
        .select({ id: propertySettings.id })
        .from(propertySettings)
        .where(
          and(eq(propertySettings.propertyId, property.id), gt(propertySettings.approvalLimit, 0)),
        )
        .limit(1),
    )) ||
    (await some(
      tx
        .select({ id: reservations.id })
        .from(reservations)
        .where(eq(reservations.propertyId, property.id))
        .limit(1),
    )) ||
    (await some(
      tx
        .select({ id: ratePlans.id })
        .from(ratePlans)
        .where(eq(ratePlans.propertyId, property.id))
        .limit(1),
    )) ||
    (await some(
      tx
        .select({ id: pricingRules.id })
        .from(pricingRules)
        .where(eq(pricingRules.propertyId, property.id))
        .limit(1),
    )) ||
    (await some(
      tx
        .select({ id: services.id })
        .from(services)
        .where(eq(services.propertyId, property.id))
        .limit(1),
    ));

  if (used) {
    throw fail(
      'CURRENCY_IN_USE',
      `${property.name} has prices or reservations in ${property.currency}`,
      { currency: property.currency },
    );
  }
};

/** A property with guests in the house or stays still to come is not archived under them. */
export const assertNothingAhead = async (tx: Tx, property: Place) => {
  const [open] = await tx
    .select({ value: count() })
    .from(reservations)
    .where(
      and(
        eq(reservations.propertyId, property.id),
        inArray(reservations.status, ['pending', 'confirmed', 'checked_in']),
        gt(reservations.checkOut, todayIn(property.timezone)),
      ),
    );

  const reservationsAhead = open?.value ?? 0;

  if (reservationsAhead > 0) {
    throw fail(
      'PROPERTY_IN_USE',
      `${property.name} still has ${reservationsAhead} reservations to finish or cancel`,
      { reservations: reservationsAhead },
    );
  }
};

/**
 * A property is deleted only while nothing was ever booked, stayed or charged there: reservations,
 * stays, folios, service orders and checks are the hotel's records and stay. Such a property is archived
 * instead.
 */
export const assertNoHistory = async (tx: Tx, property: Place) => {
  const [booked] = await tx
    .select({ value: count() })
    .from(reservations)
    .where(eq(reservations.propertyId, property.id));

  const reservationCount = booked?.value ?? 0;

  const used =
    reservationCount > 0 ||
    (await some(
      tx.select({ id: stays.id }).from(stays).where(eq(stays.propertyId, property.id)).limit(1),
    )) ||
    (await some(
      tx.select({ id: folios.id }).from(folios).where(eq(folios.propertyId, property.id)).limit(1),
    )) ||
    (await some(
      tx
        .select({ id: serviceOrders.id })
        .from(serviceOrders)
        .where(eq(serviceOrders.propertyId, property.id))
        .limit(1),
    )) ||
    (await some(
      tx.select({ id: checks.id }).from(checks).where(eq(checks.propertyId, property.id)).limit(1),
    )) ||
    (await some(
      tx
        .select({ id: tableBookings.id })
        .from(tableBookings)
        .where(eq(tableBookings.propertyId, property.id))
        .limit(1),
    ));

  if (used) {
    throw fail(
      'PROPERTY_HAS_HISTORY',
      `${property.name} has reservations, stays or charges: archive it instead`,
      { reservations: reservationCount },
    );
  }
};

/** A room type's base occupancy and adults fit in its maximum occupancy. */
export const assertOccupancy = (type: {
  baseOccupancy: number;
  maxAdults: number;
  maxOccupancy: number;
}) => {
  if (type.baseOccupancy > type.maxOccupancy || type.maxAdults > type.maxOccupancy) {
    throw fail(
      'OCCUPANCY_LIMITS',
      'The base occupancy and the adults must fit in the maximum occupancy',
    );
  }
};
