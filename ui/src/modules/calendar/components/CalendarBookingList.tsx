import { Button, Select, useFormat } from 'erxes-ui';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StatusCell } from '~/components/RecordList.tsx';
import { shownStatus } from '@/reservations/utils/holdStatus.ts';
import { RECORDS } from '~/lib/records.ts';
import type { GridReservation, ListedGrid } from '@/calendar/types/grid.ts';
import { CalendarBarLink } from './CalendarBarLink.tsx';

export const CalendarBookingList = ({
  reservations,
  grid,
  empty,
  renderAction,
}: {
  reservations: GridReservation[];
  grid: ListedGrid;
  empty: string;
  renderAction?: (reservation: GridReservation) => ReactNode;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const roomNumbers = new Map(grid.rooms.map((room) => [room.id, room.number]));
  const date = (day: string) => format.date(`${day}T00:00:00`, 'MMM d');

  if (!reservations.length) return <p className="p-3 text-sm text-muted-foreground">{empty}</p>;

  return (
    <ul className="divide-y">
      {reservations.map((booking) => {
        const room = booking.roomId ? roomNumbers.get(booking.roomId) : undefined;

        return (
          <li
            key={booking.id}
            className="flex min-w-0 flex-wrap items-start justify-between gap-2 p-3"
          >
            <div className="min-w-0 flex-1 basis-36">
              <CalendarBarLink
                id={booking.id}
                to={RECORDS.reservation.path(booking.id)}
                title={booking.number}
                label={booking.guestName ?? booking.number}
                note={grid.noteMarks[booking.id]}
                wrap
              />
              <div className="pl-1 text-xs text-muted-foreground">
                {date(booking.checkIn)} – {date(booking.checkOut)} · {room ?? t('Unassigned')}
              </div>
            </div>
            {renderAction ? renderAction(booking) : <StatusCell status={shownStatus(booking)} />}
          </li>
        );
      })}
    </ul>
  );
};

export const MobileCalendar = ({
  days,
  today,
  reservations,
  grid,
}: {
  days: string[];
  today: string;
  reservations: GridReservation[];
  grid: ListedGrid;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const [picked, setPicked] = useState(today);
  const day = days.includes(picked) ? picked : (days[0] ?? today);
  const date = (value: string) => format.date(`${value}T00:00:00`);

  return (
    <section aria-label={t('Calendar')} className="overflow-auto rounded-lg border md:hidden">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background p-2">
        <Select value={day} onValueChange={(next) => next && setPicked(next)}>
          <Select.Trigger aria-label={t('Day')}>
            <Select.Value>{date(day)}</Select.Value>
          </Select.Trigger>
          <Select.Content>
            {days.map((value) => (
              <Select.Item key={value} value={value}>
                {date(value)}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
        {days.includes(today) && day !== today && (
          <Button variant="ghost" size="sm" onClick={() => setPicked(today)}>
            {t('Today')}
          </Button>
        )}
      </div>
      <CalendarBookingList
        reservations={reservations.filter(
          (booking) => booking.checkIn <= day && booking.checkOut > day,
        )}
        grid={grid}
        empty={t('calendar-no-bookings-on-day', 'No reservations on this day.')}
      />
    </section>
  );
};
