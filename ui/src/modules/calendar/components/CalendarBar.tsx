import { cn } from 'erxes-ui';
import { useLabel } from '~/lib/format.ts';
import { BAR_TONES, FALLBACK_TONE } from '@/calendar/constants/tones.ts';
import type { CalendarBarProps } from '@/calendar/types/grid.ts';
import { CalendarBarEdges } from './CalendarBarEdges.tsx';
import { CalendarBarLink } from './CalendarBarLink.tsx';
import { CalendarBarRoomAction } from './CalendarBarRoomAction.tsx';

/** A bar on the chart: its link opens the record, and dragging it changes the booking. */
export const CalendarBar = ({ bar: placed, drag }: CalendarBarProps) => {
  const valueName = useLabel();

  // An expired hold and a guest past check-out say so, beside the colour, for screen readers and tooltips.
  const bar =
    placed.tone === 'hold_expired' || placed.tone === 'overstay'
      ? { ...placed, title: `${placed.title} · ${valueName(placed.tone)}` }
      : placed;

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
      {source && <CalendarBarEdges drag={drag} source={source} />}
      <CalendarBarLink
        id={bar.id}
        to={bar.to}
        title={bar.title}
        label={bar.label}
        note={bar.note}
      />
      {bar.roomAction && (
        <CalendarBarRoomAction id={bar.id} title={bar.title} roomAction={bar.roomAction} />
      )}
    </div>
  );
};
