import { addDays, daysBetween } from '@pms/api/dates';
import type { Drop, Dragging } from '@/calendar/types/drag.ts';

const earlier = (a: string, b: string) => (a < b ? a : b);

const later = (a: string, b: string) => (a > b ? a : b);

/** The booking's dates and room after the drag, before anything is saved. */
const bookingAfter = ({ source, grip, origin, over }: Dragging) => {
  if (grip === 'start') {
    return {
      checkIn: earlier(over.day, addDays(source.checkOut, -1)),
      checkOut: source.checkOut,
      roomId: source.roomId,
    };
  }

  if (grip === 'end') {
    return {
      checkIn: source.checkIn,
      checkOut: later(addDays(over.day, 1), addDays(source.checkIn, 1)),
      roomId: source.roomId,
    };
  }

  const shift = daysBetween(origin, over.day);

  return {
    checkIn: addDays(source.checkIn, shift),
    checkOut: addDays(source.checkOut, shift),
    roomId: over.roomId,
  };
};

/**
 * What dropping the bar here saves, or null when it changes nothing. A guest in house keeps
 * their arrival: the stay moves to another room or runs later, never earlier.
 */
export const dropOf = (dragging: Dragging): Drop | null => {
  const { source, grip, over } = dragging;

  if (source.kind === 'stay') {
    if (grip === 'move' && over.roomId !== source.roomId) {
      return { kind: 'move', id: source.id, roomId: over.roomId };
    }

    const checkOut = addDays(over.day, 1);

    return grip === 'end' && checkOut > source.checkOut
      ? { kind: 'extend', id: source.id, checkOut }
      : null;
  }

  const after = bookingAfter(dragging);

  const same =
    after.checkIn === source.checkIn &&
    after.checkOut === source.checkOut &&
    after.roomId === source.roomId;

  return same ? null : { kind: 'booking', id: source.id, ...after };
};

/** Where the bar lands if dropped now: its room and nights, for the outline the chart draws. */
export const landingOf = (dragging: Dragging | null) => {
  const drop = dragging && dropOf(dragging);

  if (!dragging || !drop) return null;

  const { source } = dragging;

  if (drop.kind === 'booking') return drop.roomId ? { ...drop, roomId: drop.roomId } : null;

  if (drop.kind === 'move')
    return { roomId: drop.roomId, checkIn: source.checkIn, checkOut: source.checkOut };

  return source.roomId
    ? { roomId: source.roomId, checkIn: source.checkIn, checkOut: drop.checkOut }
    : null;
};
