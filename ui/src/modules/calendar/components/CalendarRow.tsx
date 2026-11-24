import type { Bar, DayColumn, DayKind, Pick } from '@/calendar/types/grid.ts';
import type { CalendarDrag } from '@/calendar/types/drag.ts';
import { IconPlus } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import type { ReactNode } from 'react';
import { coveredBy, lanesOf, placeAll } from '@/calendar/utils/lanes.ts';
import { CalendarBar } from './CalendarBar.tsx';

const CELL_KINDS: Record<DayKind, string> = {
  plain: 'pms-cell border-l',
  weekend: 'pms-cell border-l bg-muted/50',
  today: 'pms-cell border-l bg-primary/5',
};

/** One night of a row, shaded for a weekend or for today. A room's night takes a dragged bar. */
export const DayCell = ({
  column,
  roomId,
  children,
}: {
  column: DayColumn;
  roomId?: string;
  children?: ReactNode;
}) => {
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

/** A room's row: its label, which stays put, the nights, and the bars laid over them. */
export const CalendarRow = ({
  label,
  columns,
  bars,
  pick,
  roomId,
  drag,
  landing,
}: {
  label: ReactNode;
  columns: DayColumn[];
  bars: Bar[];
  pick?: Pick;
  /** The room the row shows, so a dragged bar can land on its nights. */
  roomId?: string;
  drag?: CalendarDrag;
  /** Where a dragged bar would land in this row. */
  landing?: { start: number; span: number } | null;
}) => {
  const placed = placeAll(bars);
  const covered = coveredBy(bars);
  const cssVariables: Record<`--${string}`, string> = { '--lanes': String(lanesOf(placed)) };

  const landingVariables: Record<`--${string}`, string> = {
    '--start': String((landing?.start ?? 0) + 2),
    '--span': String(landing?.span ?? 1),
  };

  return (
    <div className="pms-calendar pms-lanes border-t" style={cssVariables}>
      <div className="pms-label sticky left-0 z-20 flex min-w-0 items-center gap-2 border-r bg-background px-3 text-sm">
        {label}
      </div>
      {columns.map((column) => (
        <DayCell key={column.day} column={column} roomId={roomId}>
          {pick && !column.past && !covered.has(column.index) && (
            <Button
              variant="cell"
              className="group size-full"
              aria-label={pick.name(column.day)}
              title={pick.name(column.day)}
              onClick={() => pick.open(column.day)}
            >
              <IconPlus
                aria-hidden
                className="opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
              />
            </Button>
          )}
        </DayCell>
      ))}
      {placed.map((bar) => (
        <CalendarBar key={bar.id} bar={bar} drag={drag} />
      ))}
      {landing && (
        <div
          aria-hidden
          className="pms-landing pointer-events-none z-20 m-0.5 rounded border-2 border-dashed border-primary bg-primary/10"
          style={landingVariables}
        />
      )}
    </div>
  );
};
