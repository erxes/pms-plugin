import type { Bar, CalendarView } from '@/calendar/types/grid.ts';
import { RECORDS } from '~/lib/records.ts';
import { spanOf } from './lanes.ts';

type GridReservation = CalendarView['grid']['reservations'][number];

const roomActionOf = (view: CalendarView, row: GridReservation): Bar['roomAction'] => {
  if (view.canMove && row.status === 'checked_in') return 'Move room';

  if (view.canAssign && (row.status === 'pending' || row.status === 'confirmed')) {
    return row.roomId ? 'Change room' : 'Assign room';
  }

  return undefined;
};

export const reservationBars = (view: CalendarView, roomId: string | null, typeId: string) =>
  view.grid.reservations
    .filter((row) => row.roomId === roomId && (roomId !== null || row.roomTypeId === typeId))
    .flatMap((row): Bar[] => {
      const span = spanOf(
        { from: view.from, days: view.columns.length },
        row.checkIn,
        row.checkOut,
      );

      return span
        ? [
            {
              id: row.id,
              label: row.guestName ?? row.number,
              title: row.guestName ? `${row.number} · ${row.guestName}` : row.number,
              tone: row.status,
              to: RECORDS.reservation.path(row.id),
              roomAction: roomActionOf(view, row),
              ...span,
            },
          ]
        : [];
    });
