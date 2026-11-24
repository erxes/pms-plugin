import { IconArrowsExchange, IconBed } from '@tabler/icons-react';
import { Button, cn, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { BAR_TONES, FALLBACK_TONE } from '@/calendar/constants/tones.ts';
import type { CalendarDrag, DragSource, Grip } from '@/calendar/types/drag.ts';
import type { Placed } from '@/calendar/types/grid.ts';
import { useOpenReservationAction } from '@/reservations/hooks/useReservationAction.ts';
import { RECORDS } from '~/lib/records.ts';

const EDGES: Record<Exclude<Grip, 'move'>, string> = {
  start: 'absolute inset-y-0 left-0 z-10 w-1.5 cursor-ew-resize rounded-l hover:bg-foreground/20',
  end: 'absolute inset-y-0 right-0 z-10 w-1.5 cursor-ew-resize rounded-r hover:bg-foreground/20',
};

/** A booking's ends both move; a guest in house can only stay longer. */
const DragEdges = ({ drag, source }: { drag: CalendarDrag; source: DragSource }) => (
  <>
    {source.kind === 'booking' && (
      <span aria-hidden className={EDGES.start} {...drag.grip(source, 'start')} />
    )}
    <span aria-hidden className={EDGES.end} {...drag.grip(source, 'end')} />
  </>
);

/** A bar on the chart: its link opens the record, and dragging it changes the booking. */
export const CalendarBar = ({ bar, drag }: { bar: Placed; drag?: CalendarDrag }) => {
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
  const source = drag && bar.drag;
  const held = source && drag.dragging?.source.id === source.id;

  return (
    <div
      className={cn(
        className,
        'relative flex min-w-0 overflow-visible p-0',
        source && 'cursor-grab select-none',
        held && 'opacity-50',
      )}
      style={cssVariables}
      onClickCapture={drag?.onClickCapture}
      {...(source ? drag.grip(source, 'move') : {})}
    >
      {source && <DragEdges drag={drag} source={source} />}
      <Link
        to={bar.to}
        title={bar.title}
        draggable={false}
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
