import type { Choice } from '@/reservations/types/booking.ts';

export const MAX_GROUP_ROOMS = 50;
export const MAX_ROOM_ADULTS = 50;

export type GroupOffer = Choice & { available: number; total: number };

/** One line of the group: `quantity` rooms of one type and rate, each for `adults`. */
export type RoomPlan = Partial<Choice> & { adults: number; quantity: number };

export const groupRoomCounts = (guests: number, perRoom: number) => {
  if (
    !Number.isSafeInteger(guests) ||
    !Number.isSafeInteger(perRoom) ||
    perRoom < 1 ||
    perRoom > MAX_ROOM_ADULTS
  ) {
    return [];
  }

  const rooms = Math.ceil(guests / perRoom);

  return rooms >= 2 && rooms <= MAX_GROUP_ROOMS
    ? Array.from({ length: rooms }, (_, index) => Math.min(perRoom, guests - index * perRoom))
    : [];
};

/** Counts from groupRoomCounts have one full-room size and at most one smaller room. */
export const planGroupRooms = (
  counts: number[],
  offers: ReadonlyMap<number, GroupOffer[]>,
): RoomPlan[] | null => {
  const [full] = counts;
  const last = counts.at(-1);

  if (!full || !last) return null;

  const smaller = last < full;
  const fullNeeded = counts.length - (smaller ? 1 : 0);
  const fullOffers = (offers.get(full) ?? []).toSorted((a, b) => a.total - b.total);
  const fullCapacity = fullOffers.reduce((sum, offer) => sum + offer.available, 0);

  if (fullCapacity < fullNeeded) return null;

  const finalOffer = smaller
    ? (offers.get(last) ?? [])
        .toSorted((a, b) => a.total - b.total)
        .find(
          (offer) =>
            fullCapacity > fullNeeded ||
            !fullOffers.some((other) => other.roomTypeId === offer.roomTypeId),
        )
    : undefined;

  if (smaller && !finalOffer) return null;

  const plan: RoomPlan[] = [];

  let planned = 0;

  for (const { roomTypeId, ratePlanId, available } of fullOffers) {
    const capacity = available - (finalOffer?.roomTypeId === roomTypeId ? 1 : 0);
    const quantity = Math.min(fullNeeded - planned, capacity);

    if (quantity > 0) plan.push({ roomTypeId, ratePlanId, adults: full, quantity });
    planned += Math.max(quantity, 0);
  }

  if (finalOffer)
    plan.push({
      roomTypeId: finalOffer.roomTypeId,
      ratePlanId: finalOffer.ratePlanId,
      adults: last,
      quantity: 1,
    });

  return plan;
};
