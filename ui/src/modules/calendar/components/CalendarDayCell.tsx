import type { DayCellProps, DayKind } from '@/calendar/types/grid.ts';

const CELL_KINDS: Record<DayKind, string> = {
  plain: 'pms-cell border-l',
  weekend: 'pms-cell border-l bg-muted/50',
  today: 'pms-cell border-l bg-primary/5',
};

/** One night of a row, shaded for a weekend or for today. A room's night takes a dragged bar. */
export const DayCell = ({ column, roomId, children }: DayCellProps) => {
  const cssVariables: Record<`--${string}`, string> = { '--start': String(column.index + 2) };

  return (
    <div
      className={CELL_KINDS[column.kind]}
      style={cssVariables}
      data-pms-day={column.day}
      data-pms-room={roomId}
    >
      {children}
    </div>
  );
};
