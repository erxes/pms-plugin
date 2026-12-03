import { IconPlus } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import type { CalendarRowProps } from '@/calendar/types/grid.ts';
import { coveredBy, lanesOf, placeAll } from '@/calendar/utils/lanes.ts';
import { CalendarBar } from './CalendarBar.tsx';
import { DayCell } from './CalendarDayCell.tsx';
import { CalendarLanding } from './CalendarLanding.tsx';

/** A room's row: its label, which stays put, the nights, and the bars laid over them. */
export const CalendarRow = ({
  label,
  columns,
  bars,
  pick,
  roomId,
  drag,
  landing,
  assignment,
}: CalendarRowProps) => {
  const placed = placeAll(bars);
  const covered = coveredBy(bars);
  const cssVariables: Record<`--${string}`, string> = { '--lanes': String(lanesOf(placed)) };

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
      {assignment ? (
        <CalendarLanding {...assignment} />
      ) : (
        landing && <CalendarLanding landing={landing} />
      )}
    </div>
  );
};
