/** erxes 3.x kept whole amounts (600000 MNT); 4.0 keeps the currency's smallest unit (60000000). */
export const toMinor = (amount: unknown, currency: string) => {
  const digits =
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;

  return Math.round(Number(amount ?? 0) * 10 ** digits);
};
