export const salesInvoiceTypes = ['sales:deal', 'sales:deals'];

/** Only a single distinct deal reference identifies which hotel bill to credit. */
export const singleInvoiceDealId = (value: unknown) => {
  if (typeof value !== 'string') return undefined;

  const ids = new Set(
    value
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean),
  );

  return ids.size === 1 ? ids.values().next().value : undefined;
};
