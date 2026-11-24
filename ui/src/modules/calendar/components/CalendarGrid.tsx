import { ScrollArea } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { CalendarGridProps, CalendarView } from '@/calendar/types/grid.ts';
import { columnsOf } from '@/calendar/utils/lanes.ts';
import { useCalendarDrag } from '@/calendar/hooks/useCalendarDrag.ts';
import { useAccess } from '~/lib/access.tsx';
import { CalendarHeader } from './CalendarHeader.tsx';
import { CalendarRoomTypeRows } from './CalendarRoomTypeRows.tsx';

/** Each room type, its rooms, and the bookings, blocks and holds on their nights. */
export const CalendarGrid = ({ grid, from, timezone, days, type, onNew }: CalendarGridProps) => {
  const { t } = useTranslation('pms');
  const { can, readOnly } = useAccess();
  const cssVariables: Record<`--${string}`, string> = { '--days': String(days.length) };
  const drag = useCalendarDrag(grid.rooms);

  const view: CalendarView = {
    grid,
    from,
    timezone,
    columns: columnsOf(days, grid.today),
    canAssign: !readOnly && can('pms.reservation.manage'),
    canMove: !readOnly && can('pms.stay.manage'),
    onNew,
    drag,
  };

  const selected = grid.roomTypes.find(({ id }) => id === type);
  const types = selected ? [selected] : grid.roomTypes;

  return (
    <div className="min-h-0 min-w-0 rounded-lg border bg-background" style={cssVariables}>
      <ScrollArea.Root gutter className="h-full min-h-0 min-w-0">
        <ScrollArea.Viewport render={<section />} aria-label={t('Calendar')} tabIndex={0}>
          <CalendarHeader columns={view.columns} />
          {types.map((roomType) => (
            <CalendarRoomTypeRows key={roomType.id} view={view} roomType={roomType} />
          ))}
        </ScrollArea.Viewport>
        <ScrollArea.Bar orientation="horizontal" className="opacity-100" />
        <ScrollArea.Bar />
      </ScrollArea.Root>
    </div>
  );
};
