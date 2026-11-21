import type { PriceSnapshot as Snapshot } from '#/db/schema/reservations.ts';

export const taxOn = (amount: number, percent: number, included: boolean) =>
  included
    ? Math.round((amount * percent) / (100 + percent))
    : Math.round((amount * percent) / 100);

export const totalled = (
  price: Omit<Snapshot, 'roomTotal' | 'tax' | 'total' | 'quotedAt'>,
): Snapshot => {
  const roomTotal = price.nights.reduce((sum, night) => sum + night.price, 0);
  const discount = Math.min(price.discount, roomTotal);

  const tax =
    price.nights.reduce((sum, night) => sum + night.tax, 0) -
    taxOn(discount, price.taxPercent, price.taxIncluded);

  const net = roomTotal - discount;

  return {
    ...price,
    roomTotal,
    discount,
    tax,
    total: price.taxIncluded ? net : net + tax,
    quotedAt: new Date().toISOString(),
  };
};

/**
 * The price of a stay cut short at `checkOut`. The discount shrinks with the room total, so a
 * guest who leaves early keeps the same share off, not the whole amount.
 */
export const shortened = (price: Snapshot, checkOut: string, checkIn = '') => {
  const nights = price.nights.filter((night) => night.date >= checkIn && night.date < checkOut);
  const kept = nights.reduce((sum, night) => sum + night.price, 0);

  const discount = price.roomTotal > 0 ? Math.round((price.discount * kept) / price.roomTotal) : 0;

  return totalled({ ...price, nights, discount });
};
