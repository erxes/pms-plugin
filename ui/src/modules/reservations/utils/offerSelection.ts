import type { Availability, Available, Choice, Offer } from '@/reservations/types/booking.ts';

export const bookable = (item: Available, offer: Offer) =>
  offer.unavailable === null && item.available > 0;

const cheapest = (availability: Availability, roomTypeId?: string) =>
  availability.items
    .filter((item) => !roomTypeId || item.roomType.id === roomTypeId)
    .flatMap((item) =>
      item.offers
        .filter((offer) => bookable(item, offer))
        .map((offer) => ({
          roomTypeId: item.roomType.id,
          ratePlanId: offer.ratePlanId,
          total: offer.price?.total ?? Number.POSITIVE_INFINITY,
        })),
    )
    .toSorted((a, b) => a.total - b.total)[0];

export const firstOffer = (availability: Availability | undefined, roomTypeId?: string) => {
  const best = availability && cheapest(availability, roomTypeId);

  return best ? { roomTypeId: best.roomTypeId, ratePlanId: best.ratePlanId } : null;
};

export const isBookable = (availability: Availability | undefined, choice: Choice) =>
  availability?.items.some(
    (item) =>
      item.roomType.id === choice.roomTypeId &&
      item.offers.some((offer) => offer.ratePlanId === choice.ratePlanId && bookable(item, offer)),
  );
