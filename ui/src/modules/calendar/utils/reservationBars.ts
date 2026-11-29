import type { Bar, CalendarView } from '@/calendar/types/grid.ts';
import { RECORDS } from '~/lib/records.ts';
import { otaName } from '@/channels/utils/otaNames.ts';
import { spanOf } from './lanes.ts';

type GridReservation = CalendarView['grid']['reservations'][number];

const roomActionOf = (view: CalendarView, row: GridReservation): Bar['roomAction'] => {
  if (view.canMove && row.status === 'checked_in') return 'Move room';

  if (view.canAssign && (row.status === 'pending' || row.status === 'confirmed')) {
    return row.roomId ? 'Change room' : 'Assign room';
  }

  return undefined;
};

const dragOf = (view: CalendarView, row: GridReservation): Bar['drag'] => {
  const dates = {
    number: row.number,
    checkIn: row.checkIn,
    checkOut: row.checkOut,
    roomId: row.roomId,
  };

  if (view.canMove && row.status === 'checked_in') {
    const stay = view.grid.stays.find((candidate) => candidate.reservationId === row.id);

    return stay ? { kind: 'stay', id: stay.id, ...dates } : undefined;
  }

  return view.canAssign && (row.status === 'pending' || row.status === 'confirmed')
    ? { kind: 'booking', id: row.id, ...dates }
    : undefined;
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
              title: [row.number, row.guestName, row.ota && otaName(row.ota)]
                .filter(Boolean)
                .join(' · '),
              tone: row.status,
              to: RECORDS.reservation.path(row.id),
              roomAction: roomActionOf(view, row),
              drag: dragOf(view, row),
              ...span,
            },
          ]
        : [];
    });
