import { and, count, eq, gt, inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { ratePlans } from '#/db/schema/rates.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { services } from '#/db/schema/services.ts';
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
