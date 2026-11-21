import type { ReservationListed } from '~/lib/api.ts';

const latestFirst = (a: ReservationListed, b: ReservationListed) =>
  b.checkIn.localeCompare(a.checkIn) || b.id.localeCompare(a.id);

export const latestReservations = (items: ReservationListed[], limit: number) => {
  const byId = new Map(items.map((item) => [item.id, item]));

  return [...byId.values()].toSorted(latestFirst).slice(0, limit);
};
