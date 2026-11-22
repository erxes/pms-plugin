import type { Bar, DayColumn, DayKind, Placed, Pick } from '@/calendar/types/grid.ts';
import { IconArrowsExchange, IconBed, IconPlus } from '@tabler/icons-react';
import { Button, cn, useOpenRecord } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { coveredBy, lanesOf, placeAll } from '@/calendar/utils/lanes.ts';
import { BAR_TONES, FALLBACK_TONE } from '@/calendar/constants/tones.ts';
import { useOpenReservationAction } from '@/reservations/hooks/useReservationAction.ts';
import { RECORDS } from '~/lib/records.ts';

const CELL_KINDS: Record<DayKind, string> = {
  plain: 'pms-cell border-l',
  weekend: 'pms-cell border-l bg-muted/50',
  today: 'pms-cell border-l bg-primary/5',
};

const CalendarBar = ({ bar }: { bar: Placed }) => {
  const { canOpen, open } = useOpenRecord();
  const openAction = useOpenReservationAction();
  const { t } = useTranslation('pms');

  const cssVariables: Record<`--${string}`, string> = {
    '--start': String(bar.start + 2),
    '--span': String(bar.span),
    '--lane': String(bar.lane + 1),
  };

  const className = BAR_TONES[bar.tone] ?? FALLBACK_TONE;

  if (!bar.to) {
    return (
      <div title={bar.title} className={className} style={cssVariables}>
        <span aria-hidden>{bar.label}</span>
        <span className="sr-only">{bar.title}</span>
      </div>
    );
  }

  const record = { contentType: RECORDS.reservation.type, contentId: bar.id };
  const roomAction = canOpen && bar.roomAction ? t(bar.roomAction) : null;
  const RoomIcon = bar.roomAction === 'Assign room' ? IconBed : IconArrowsExchange;

  return (
    <div className={cn(className, 'flex min-w-0 overflow-visible p-0')} style={cssVariables}>
      <Link
        to={bar.to}
        title={bar.title}
        className="flex min-w-0 flex-1 items-center rounded pl-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onClick={(event) => {
          // Modified clicks keep the link's normal full-page behavior.
          if (
            canOpen &&
            event.button === 0 &&
            !event.metaKey &&
            !event.ctrlKey &&
            !event.shiftKey &&
            !event.altKey
          ) {
            event.preventDefault();
            open(record);
          }
        }}
      >
        <span className="truncate">{bar.label}</span>
      </Link>
      {roomAction && (
        <Button
          variant="ghost"
          size="icon"
          className="size-6 shrink-0 self-center"
          aria-label={`${roomAction} · ${bar.title}`}
          title={roomAction}
          onClick={() => openAction(bar.id, bar.roomAction === 'Move room' ? 'move' : 'room')}
        >
          <RoomIcon aria-hidden />
        </Button>
      )}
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
