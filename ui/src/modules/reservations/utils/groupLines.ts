import type { GroupQuote } from '@/reservations/types/groups.ts';
import { MAX_GROUP_ROOMS } from '@/reservations/utils/groupRoomPlan.ts';

/** A group's size: its rooms (every line's quantity) and the guests they sleep. */
export const groupTotalsOf = (lines: { quantity: number; adults: number; children: number }[]) =>
  lines.reduce(
    (totals, line) => ({
      rooms: totals.rooms + line.quantity,
      guests: totals.guests + line.quantity * (line.adults + line.children),
    }),
    { rooms: 0, guests: 0 },
  );

const roomsIn = (lines: { quantity: number }[]) =>
  lines.reduce((sum, line) => sum + line.quantity, 0);

/**
 * How many rooms a line may take (`max`) and how many of its type are still free for it (`free`):
 * its type's free rooms less the type's other lines, within what the group's limit leaves after
 * every other line.
 */
export const lineRoomsOf = (
  lines: { id: string; quantity: number }[],
  quotes: Record<string, Pick<GroupQuote, 'roomTypeId' | 'available'> | undefined>,
  id: string,
) => {
  const others = lines.filter((line) => line.id !== id);
  const left = MAX_GROUP_ROOMS - roomsIn(others);
  const quote = quotes[id];

  if (!quote) return { max: left, free: undefined };

  const free =
    quote.available -
    roomsIn(others.filter((line) => quotes[line.id]?.roomTypeId === quote.roomTypeId));

  return { max: Math.min(free, left), free };
};

/** The rooms of each type the other lines of a draft already take. */
export const typesTakenElsewhere = (
  lines: { id: string; quantity: number }[],
  quotes: Record<string, Pick<GroupQuote, 'roomTypeId'> | undefined>,
  id: string,
) => {
  const taken: Record<string, number> = {};

  for (const line of lines) {
    const type = quotes[line.id]?.roomTypeId;

    if (line.id !== id && type) taken[type] = (taken[type] ?? 0) + line.quantity;
  }

  return taken;
};

/**
 * The room types a line may still pick, each with the rooms left for it: a type stays while the
 * other lines leave it a room, and the line's own type always stays so editing keeps it.
 */
export const typesLeftOf = <Item extends { roomType: { id: string }; available: number }>(
  items: Item[],
  taken: Record<string, number>,
  own?: string,
) =>
  items.flatMap((item) => {
    const left = item.available - (taken[item.roomType.id] ?? 0);

    return left > 0 || item.roomType.id === own ? [{ ...item, left }] : [];
  });

/**
 * The rooms the draft's lines name, as room pickers read them. Only a line for one room names a
 * room; the whole group stays the same nights.
 */
export const linePicksOf = (
  lines: { id: string; quantity: number; roomId?: string | null }[],
  dates: { from: string; to: string },
) =>
  lines.map((line) => ({
    id: line.id,
    roomId: line.quantity === 1 ? line.roomId : null,
    checkIn: dates.from,
    checkOut: dates.to,
  }));
