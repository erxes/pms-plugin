import type { CalendarGridProps, CalendarView } from '@/calendar/types/grid.ts';
import { columnsOf } from '@/calendar/utils/lanes.ts';
import { useAccess } from '~/lib/access.tsx';
import { CalendarHeader } from './CalendarHeader.tsx';
import { CalendarRoomTypeRows } from './CalendarRoomTypeRows.tsx';

/** Each room type, its rooms, and the bookings, blocks and holds on their nights. */
export const CalendarGrid = ({ grid, from, timezone, days, type, onNew }: CalendarGridProps) => {
  const { can, readOnly } = useAccess();
  const cssVariables: Record<`--${string}`, string> = { '--days': String(days.length) };

  const view: CalendarView = {
    grid,
    from,
    timezone,
    columns: columnsOf(days, grid.today),
    canAssign: !readOnly && can('pms.reservation.manage'),
    canMove: !readOnly && can('pms.stay.manage'),
    onNew,
  };

  const selected = grid.roomTypes.find(({ id }) => id === type);
  const types = selected ? [selected] : grid.roomTypes;

  return (
    <div
      className="pms-calendar-frame min-h-0 rounded-lg border bg-background"
      style={cssVariables}
    >
      <div>
        <CalendarHeader columns={view.columns} />
        {types.map((roomType) => (
          <CalendarRoomTypeRows key={roomType.id} view={view} roomType={roomType} />
        ))}
      </div>
    </div>
  );
};
