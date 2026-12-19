import { addDays } from '@pms/api/dates';
import type { Bar, CalendarView } from '@/calendar/types/grid.ts';
import { RECORDS } from '~/lib/records.ts';
import { otaName } from '@/channels/utils/otaNames.ts';
import { shownStatus } from '@/reservations/utils/holdStatus.ts';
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

/** In house after check-out: the guest holds the room tonight, so the bar runs to tomorrow. */
const overstays = (view: CalendarView, row: GridReservation) =>
  row.status === 'checked_in' && row.checkOut <= view.grid.today;

/** The guest and the group the booking belongs to; a group's name stays after guests are assigned. */
const whoOf = (row: GridReservation) => [row.guestName, row.groupName].filter(Boolean).join(' · ');

export const reservationBars = (view: CalendarView, roomId: string | null, typeId: string) =>
  view.grid.reservations
    .filter((row) => row.roomId === roomId && (roomId !== null || row.roomTypeId === typeId))
    .flatMap((row): Bar[] => {
      const note = view.grid.noteMarks[row.id];

      const over = overstays(view, row);

      const span = spanOf(
        { from: view.from, days: view.columns.length },
        row.checkIn,
        over ? addDays(view.grid.today, 1) : row.checkOut,
      );

      return span
        ? [
            {
              id: row.id,
              label: whoOf(row) || row.number,
              title: [row.number, whoOf(row), row.ota && otaName(row.ota)]
                .filter(Boolean)
                .join(' · '),
              tone: over ? 'overstay' : shownStatus(row),
              to: RECORDS.reservation.path(row.id),
              roomAction: roomActionOf(view, row),
              drag: dragOf(view, row),
              ...(note && { note }),
              ...span,
            },
          ]
        : [];
    });
