import { addDays } from '@pms/api/dates';
import { READY } from '@/rooms/constants/pickers.ts';

/** Nights `[checkIn, checkOut)`: a guest leaving on a day frees the room for one arriving. */
export interface Stay {
  checkIn: string;
  checkOut: string;
}

/** A room another row of the same form already took for its nights. */
export type Picked = Stay & { roomId: string };

/** A row of a form that picks rooms, as `pickedElsewhere` reads it. */
export type PickingRow = Stay & { id: string; roomId: string | null | undefined };

interface ListedRoom {
  id: string;
  roomTypeId: string;
  state: string;
}

/** A room's busy nights from `availability.rooms`; `to` null is a block with no end. */
interface BusyRoom {
  id: string;
  busy: { from: string; to: string | null }[];
}

/** Why a picker has no room: none of the type, all booked, taken by other rows, none ready. */
export type EmptyChoice = 'none' | 'booked' | 'picked' | 'not-ready';

const overlaps = (stay: Stay, from: string, to: string | null) =>
  from < stay.checkOut && (to === null || to > stay.checkIn);

/** Rooms the other rows of a form took, so this row does not offer them twice. */
export const pickedElsewhere = (rows: PickingRow[], id: string): Picked[] =>
  rows.flatMap(({ id: rowId, roomId, checkIn, checkOut }) =>
    rowId !== id && roomId ? [{ roomId, checkIn, checkOut }] : [],
  );

/**
 * The rooms a picker offers, by the server's rules: a room of the asked type, sold (listed by
 * `availability.rooms`), with no booking or block on a night of the stay and not taken by
 * another row of the form for an overlapping night. Without dates (`busy`/`stay` unset) every
 * room of the type is offered. `empty` says why nothing is left.
 */
export const roomChoicesOf = ({
  rooms,
  busy,
  stay,
  roomTypeId,
  picked = [],
  exclude,
  readyOnly,
}: {
  rooms: ListedRoom[];
  busy?: BusyRoom[];
  stay?: Stay;
  roomTypeId?: string;
  picked?: Picked[];
  exclude?: string;
  readyOnly?: boolean;
}): { ids: string[]; empty: EmptyChoice | null } => {
  const nights = new Map(busy?.map((one) => [one.id, one.busy]));

  const ofType = rooms.filter(
    (room) =>
      room.id !== exclude &&
      (!roomTypeId || room.roomTypeId === roomTypeId) &&
      (!busy || nights.has(room.id)),
  );

  const unbooked = ofType.filter(
    (room) =>
      !stay || !(nights.get(room.id) ?? []).some(({ from, to }) => overlaps(stay, from, to)),
  );

  const unpicked = unbooked.filter(
    (room) =>
      !picked.some(
        (other) =>
          other.roomId === room.id && (!stay || overlaps(stay, other.checkIn, other.checkOut)),
      ),
  );

  const ids = unpicked
    .filter((room) => !readyOnly || READY.includes(room.state))
    .map((room) => room.id);

  const empty = (): EmptyChoice | null => {
    if (ids.length) return null;

    if (!ofType.length) return 'none';

    if (!unbooked.length) return 'booked';

    return unpicked.length ? 'not-ready' : 'picked';
  };

  return { ids, empty: empty() };
};

/**
 * The nights a guest in house moves for: from today to check-out, or tonight alone when the guest
 * stays past it, as the server keeps the room until the desk extends the stay.
 */
export const stayFromToday = (today: string, checkOut: string): Stay => ({
  checkIn: today,
  checkOut: checkOut > today ? checkOut : addDays(today, 1),
});
