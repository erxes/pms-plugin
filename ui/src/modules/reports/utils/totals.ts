/** Adds up one figure of each row. */
export const sumOf = <T>(rows: readonly T[], pick: (row: T) => number) =>
  rows.reduce((sum, row) => sum + pick(row), 0);

/** A part's share of the whole in percent to one decimal; null when the whole is nothing. */
export const shareOf = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;

/** An amount per night, rounded to the minor unit; 0 when nothing was sold. */
export const perNight = (amount: number, nights: number) =>
  nights > 0 ? Math.round(amount / nights) : 0;
