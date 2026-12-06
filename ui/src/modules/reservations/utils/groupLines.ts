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
