import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { type Bar, lanesOf, type Placed, placeAll } from './lanes.ts';

const TONES: Record<string, string> = {
  pending:
    'pms-bar z-10 mx-px my-0.5 truncate rounded border border-warning bg-warning/20 px-1.5 py-0.5 text-xs text-warning-text',
  confirmed:
    'pms-bar z-10 mx-px my-0.5 truncate rounded border border-success bg-success/20 px-1.5 py-0.5 text-xs text-success-text',
  checked_in:
    'pms-bar z-10 mx-px my-0.5 truncate rounded border border-info bg-info/20 px-1.5 py-0.5 text-xs text-info-text',
  checked_out:
    'pms-bar z-10 mx-px my-0.5 truncate rounded border bg-muted px-1.5 py-0.5 text-xs text-muted-foreground',
  out_of_order:
    'pms-bar z-10 mx-px my-0.5 truncate rounded border border-destructive bg-destructive/20 px-1.5 py-0.5 text-xs text-destructive-text',
  out_of_service:
    'pms-bar z-10 mx-px my-0.5 truncate rounded border border-dashed bg-muted px-1.5 py-0.5 text-xs text-muted-foreground',
};

const CalendarBar = ({ bar }: { bar: Placed }) => {
  const cssVariables: Record<`--${string}`, string> = {
    '--start': String(bar.start + 2),
    '--span': String(bar.span),
    '--lane': String(bar.lane + 1),
  };

  const className = TONES[bar.tone] ?? TONES.checked_out;

  return bar.to ? (
    <Link to={bar.to} title={bar.title} className={className} style={cssVariables}>
      {bar.label}
    </Link>
  ) : (
    <div title={bar.title} className={className} style={cssVariables}>
      {bar.label}
    </div>
  );
};

export const DayCell = ({
  index,
  today,
  children,
}: {
  index: number;
  today: boolean;
  children?: ReactNode;
}) => {
  const cssVariables: Record<`--${string}`, string> = { '--start': String(index + 2) };

  return (
    <div
      className={
        today
          ? 'pms-cell border-l bg-accent px-1 py-1 text-center text-xs font-semibold'
          : 'pms-cell border-l px-1 py-1 text-center text-xs text-muted-foreground'
      }
      style={cssVariables}
    >
      {children}
    </div>
  );
};

export const CalendarRow = ({
  label,
  days,
  today,
  bars,
  muted,
}: {
  label: ReactNode;
  days: string[];
  today: string;
  bars: Bar[];
  muted?: boolean;
}) => {
  const placed = placeAll(bars);
  const cssVariables: Record<`--${string}`, string> = { '--lanes': String(lanesOf(placed)) };

  return (
    <div className="pms-calendar border-t" style={cssVariables}>
      <div
        className={
          muted
            ? 'pms-label truncate px-2 py-1 text-xs text-muted-foreground'
            : 'pms-label truncate px-2 py-1 text-sm'
        }
      >
        {label}
      </div>
      {days.map((day, index) => (
        <DayCell key={day} index={index} today={day === today} />
      ))}
      {placed.map((bar) => (
        <CalendarBar key={bar.id} bar={bar} />
      ))}
    </div>
  );
};
