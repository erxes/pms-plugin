import { IconPlus } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  type Bar,
  coveredBy,
  type DayColumn,
  type DayKind,
  lanesOf,
  type Placed,
  placeAll,
} from './lanes.ts';
import { BAR_TONES, FALLBACK_TONE } from './tones.ts';

const CELL_KINDS: Record<DayKind, string> = {
  plain: 'pms-cell border-l',
  weekend: 'pms-cell border-l bg-muted/50',
  today: 'pms-cell border-l bg-primary/5',
};

const CalendarBar = ({ bar }: { bar: Placed }) => {
  const cssVariables: Record<`--${string}`, string> = {
    '--start': String(bar.start + 2),
    '--span': String(bar.span),
    '--lane': String(bar.lane + 1),
  };

  const className = BAR_TONES[bar.tone] ?? FALLBACK_TONE;

  return bar.to ? (
    <Link
      to={bar.to}
      title={bar.title}
      className={`${className} focus-visible:ring-2 focus-visible:ring-ring`}
      style={cssVariables}
    >
      {bar.label}
    </Link>
  ) : (
    <div title={bar.title} className={className} style={cssVariables}>
      {bar.label}
    </div>
  );
};

/** One night of a row, shaded for a weekend or for today. */
export const DayCell = ({ column, children }: { column: DayColumn; children?: ReactNode }) => {
  const cssVariables: Record<`--${string}`, string> = { '--start': String(column.index + 2) };

  return (
    <div className={CELL_KINDS[column.kind]} style={cssVariables}>
      {children}
    </div>
  );
};

/** What a free night of a room does when picked: its button's name, and the action. */
export interface Pick {
  name: (day: string) => string;
  open: (day: string) => void;
}

/** A room's row: its label, which stays put, the nights, and the bars laid over them. */
export const CalendarRow = ({
  label,
  columns,
  bars,
  pick,
}: {
  label: ReactNode;
  columns: DayColumn[];
  bars: Bar[];
  pick?: Pick;
}) => {
  const placed = placeAll(bars);
  const covered = coveredBy(bars);
  const cssVariables: Record<`--${string}`, string> = { '--lanes': String(lanesOf(placed)) };

  return (
    <div className="pms-calendar pms-lanes border-t" style={cssVariables}>
      <div className="pms-label sticky left-0 z-20 flex min-w-0 items-center gap-2 border-r bg-background px-3 text-sm">
        {label}
      </div>
      {columns.map((column) => (
        <DayCell key={column.day} column={column}>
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
        <CalendarBar key={bar.id} bar={bar} />
      ))}
    </div>
  );
};
