import type { OfferPriceProps } from '@/reservations/types/booking.ts';

/** What one night comes to when the stay is longer than a night; null for a single night. */
export const nightly = (price: OfferPriceProps['price']) => {
  const count = price.nights.length;

  if (count < 2) return null;

  return {
    amount: Math.round(price.total / count),
    even: price.nights.every((night) => night.price === price.nights[0]?.price),
  };
};

export const count = (value: string, least: number) =>
  Math.max(Number.parseInt(value, 10) || 0, least);
