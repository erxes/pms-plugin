import { type AnyColumn, inArray, type SQL, sql } from 'drizzle-orm';

const digitsOf = (currency: string) =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
    .maximumFractionDigits ?? 2;

export const majorAmount = (minor: number, currency: string) => minor / 10 ** digitsOf(currency);

/** Currencies whose smallest unit is not a hundredth, by their number of decimals. */
const UNUSUAL = Map.groupBy(
  Intl.supportedValuesOf('currency').filter((currency) => digitsOf(currency) !== 2),
  digitsOf,
);

/**
 * An amount kept in the currency's smallest unit, as people type it: 1250 USD is 12.50 and
 * 500 JPY is 500. For a number filter, which compares what the member typed.
 */
export const inMajorUnits = (amount: SQL | AnyColumn, currency: AnyColumn) => {
  const cases = [...UNUSUAL].map(
    ([digits, codes]) => sql`when ${inArray(currency, codes)} then ${10 ** digits}`,
  );

  return sql`((${amount})::numeric / (case ${sql.join(cases, sql` `)} else 100 end))`;
};
