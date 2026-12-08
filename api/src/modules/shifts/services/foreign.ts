import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import type { ForeignCount } from '#/db/schema/shifts.ts';
import { fail } from '#/lib/errors.ts';
import { Currency, Money } from '#/lib/validation.ts';
import { settingsFor } from '#/modules/settings/services/settings.ts';
import { type DrawerShiftRow, expectedForeign, type Totals } from './shifts.ts';

type Amount = { currency: string; amount: number };

/** The foreign cash the holder counts at the start of a shift. */
export const OpeningForeign = z
  .array(z.object({ currency: Currency, counted: Money }))
  .max(10)
  .optional();

/** The foreign cash the holder counts at the close, and what stays in the drawer. */
export const ClosingForeign = z
  .array(
    z
      .object({ currency: Currency, counted: Money, leftInDrawer: Money })
      .refine((count) => count.leftInDrawer <= count.counted, {
        message: 'The drawer cannot keep more than was counted',
        path: ['leftInDrawer'],
      }),
  )
  .max(10)
  .optional();

/**
 * Every currency a count covers: those the property takes, those the drawer holds and any the
 * holder counted. Each needs its own count, so foreign cash never goes uncounted.
 */
const toCount = async (
  tx: Tx,
  propertyId: string,
  held: Amount[],
  counted: { currency: string }[],
) => {
  const { cashCurrencies } = await settingsFor(tx, propertyId);

  return [
    ...new Set([
      ...cashCurrencies,
      ...held.map((amount) => amount.currency),
      ...counted.map((count) => count.currency),
    ]),
  ].toSorted();
};

const countOf = <Count extends { currency: string }>(counts: Count[], currency: string) => {
  const count = counts.find((candidate) => candidate.currency === currency);

  if (!count) {
    throw fail('COUNT_REQUIRED', `Count the ${currency} in the drawer`, { currency });
  }

  return count;
};

const heldIn = (held: Amount[], currency: string) =>
  held.find((amount) => amount.currency === currency)?.amount ?? 0;

/** The foreign counts a shift opens with, against what the last shift left in the drawer. */
export const openingCounts = async (
  tx: Tx,
  propertyId: string,
  left: Amount[],
  counts: z.infer<typeof OpeningForeign> = [],
): Promise<ForeignCount[]> =>
  (await toCount(tx, propertyId, left, counts)).map((currency) => ({
    currency,
    openingExpected: heldIn(left, currency),
    openingCounted: countOf(counts, currency).counted,
    closingExpected: null,
    closingCounted: null,
    leftInDrawer: null,
  }));

/** The foreign counts a shift closes with, against the cash its movements say it holds. */
export const closingCounts = async (
  tx: Tx,
  shift: Pick<DrawerShiftRow, 'propertyId' | 'foreignCounts'>,
  totals: Totals,
  counts: z.infer<typeof ClosingForeign> = [],
): Promise<ForeignCount[]> => {
  const expected = expectedForeign(shift, totals);

  return (await toCount(tx, shift.propertyId, expected, counts)).map((currency) => {
    const opening = shift.foreignCounts.find((count) => count.currency === currency);
    const count = countOf(counts, currency);

    return {
      currency,
      openingExpected: opening?.openingExpected ?? 0,
      openingCounted: opening?.openingCounted ?? 0,
      closingExpected: heldIn(expected, currency),
      closingCounted: count.counted,
      leftInDrawer: count.leftInDrawer,
    };
  });
};

/** Whether any foreign count found another amount than was expected. */
export const foreignDiffers = (counts: ForeignCount[]) =>
  counts.some((count) =>
    count.closingCounted === null
      ? count.openingCounted !== count.openingExpected
      : count.closingCounted !== count.closingExpected,
  );

/**
 * How much foreign cash a move may take out of the drawer. Only a currency the property takes
 * moves, and no more of it than the drawer holds.
 */
export const foreignHeld = async (
  tx: Tx,
  shift: Pick<DrawerShiftRow, 'propertyId' | 'foreignCounts'>,
  totals: Totals,
  currency: string,
) => {
  const { cashCurrencies } = await settingsFor(tx, shift.propertyId);

  if (!cashCurrencies.includes(currency)) {
    throw fail('CURRENCY_OFF', `This property does not take ${currency} in cash`, { currency });
  }

  return heldIn(expectedForeign(shift, totals), currency);
};
