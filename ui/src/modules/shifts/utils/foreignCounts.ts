type Amount = { currency: string; amount: number };

/** Every foreign currency a count covers: those the property takes and those the drawer holds. */
export const currenciesToCount = (taken: readonly string[], held: readonly Amount[]) =>
  [...new Set([...taken, ...held.map((amount) => amount.currency)])].toSorted();

/** What the drawer should hold in one currency; nothing when it holds none. */
export const expectedIn = (held: readonly Amount[], currency: string) =>
  held.find((amount) => amount.currency === currency)?.amount ?? 0;

/** Whether any typed count differs from what the drawer should hold in that currency. */
export const anyDiffers = (held: readonly Amount[], counted: Record<string, number | undefined>) =>
  Object.entries(counted).some(
    ([currency, amount]) => amount !== undefined && amount !== expectedIn(held, currency),
  );
