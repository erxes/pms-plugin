import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { CalendarRoomRowProps } from '@/calendar/types/grid.ts';
import { landingOf } from '@/calendar/utils/drag.ts';
import { spanOf } from '@/calendar/utils/lanes.ts';
import { CalendarRoomLabel } from './CalendarRoomLabel.tsx';
import { CalendarRow } from './CalendarRow.tsx';

export const CalendarRoomRow = ({ view, room, bars }: CalendarRoomRowProps) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { onNew, drag } = view;
  const landing = landingOf(drag?.dragging ?? null);
  const range = { from: view.from, days: view.columns.length };
  const assignment = view.assignment?.roomIds.has(room.id) ? view.assignment : undefined;
  const dates = assignment?.reservation;
  const span = dates && spanOf(range, dates.checkIn, dates.checkOut);

  return (
    <CalendarRow
      label={<CalendarRoomLabel room={room} />}
      columns={view.columns}
      bars={bars}
      roomId={room.id}
      drag={drag}
      assignment={
        assignment && span
          ? {
              landing: span,
              label: t('calendar-assign-to', {
                defaultValue: 'Assign room {{room}}',
                room: room.number,
              }),
              assign: () => assignment.assign(room.id),
              pending: assignment.pending,
            }
          : undefined
      }
      landing={
        landing?.roomId === room.id ? spanOf(range, landing.checkIn, landing.checkOut) : null
      }
      pick={
        onNew && room.sellable
          ? {
              name: (day) =>
                t('calendar-new-on', {
                  defaultValue: 'New reservation: room {{room}}, {{day}}',
                  room: room.number,
                  day: format.date(`${day}T00:00:00`),
                }),
              open: (day) => onNew(room, day),
            }
          : undefined
      }
    />
  );
};
