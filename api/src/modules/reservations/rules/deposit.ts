/** A stay's deposit: its rate plan's percent of the total, rounded to the currency's smallest unit. */
export const depositOf = (total: number, depositPercent: number) =>
  Math.round((total * depositPercent) / 100);
