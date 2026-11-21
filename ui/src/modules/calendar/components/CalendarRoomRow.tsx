import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { CalendarRoomRowProps } from '@/calendar/types/grid.ts';
import { CalendarRoomLabel } from './CalendarRoomLabel.tsx';
import { CalendarRow } from './CalendarRow.tsx';

export const CalendarRoomRow = ({ view, room, bars }: CalendarRoomRowProps) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { onNew } = view;

  return (
    <CalendarRow
      label={<CalendarRoomLabel room={room} />}
      columns={view.columns}
      bars={bars}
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
