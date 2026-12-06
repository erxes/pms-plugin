/** Where a group's booking stands, read from its rooms. */
export type GroupStageOf = 'inquiry' | 'held' | 'expired' | 'confirmed' | 'mixed';

const BOOKED = new Set(['confirmed', 'checked_in', 'checked_out']);
const DROPPED = new Set(['cancelled', 'no_show']);

/** The group's rooms that still count: not cancelled and not a no-show. */
export const liveRoomsOf = <Room extends { status: string }>(rooms: Room[]) =>
  rooms.filter((room) => !DROPPED.has(room.status));

/**
 * A group is an inquiry while every room is pending with no deadline, held while every room is
 * pending until a deadline still ahead, expired once that deadline has passed, and confirmed once
 * every room is confirmed, in house or checked out; any other mix is `mixed`. Cancelled and
 * no-show rooms are left out; with none left it is `mixed`.
 */
export const groupStageOf = (
  all: { status: string; heldUntil: Date | string | null }[],
  now: Date,
): GroupStageOf => {
  const rooms = liveRoomsOf(all);

  if (rooms.length === 0) return 'mixed';

  if (rooms.every((room) => BOOKED.has(room.status))) return 'confirmed';

  if (!rooms.every((room) => room.status === 'pending')) return 'mixed';

  if (rooms.every((room) => room.heldUntil === null)) return 'inquiry';

  const deadlines = rooms.map((room) =>
    room.heldUntil ? new Date(room.heldUntil).getTime() : null,
  );

  if (deadlines.every((at) => at !== null && at > now.getTime())) return 'held';

  return deadlines.every((at) => at !== null && at <= now.getTime()) ? 'expired' : 'mixed';
};
