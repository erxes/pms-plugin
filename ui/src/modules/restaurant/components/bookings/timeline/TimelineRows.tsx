import { cn, useFormat } from 'erxes-ui';
import type { MouseEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TZDate } from '@date-fns/tz';
import { BLOCK_TONES } from '@/restaurant/components/bookings/BookingStatus.tsx';
import {
  type DayWindow,
  percent,
  shareOf,
  snap,
} from '@/restaurant/components/bookings/bookingTime.ts';
import { useNow } from '@/restaurant/components/screen/Screen.tsx';
import type { TableBooking } from '@/restaurant/types.ts';
import type { BlockDrag } from './useBlockDrag.ts';

/** A booking on its row: placed by its time, coloured by its status, dragged to move. */
const Block = ({
  booking,
  window,
  timezone,
  drag,
}: {
  booking: TableBooking;
  window: DayWindow;
  timezone: string;
  drag: BlockDrag;
}) => {
  const { time } = useFormat();
  const left = shareOf(window, booking.startsAt);
  const right = shareOf(window, booking.endsAt);
  const offset = drag.offset?.id === booking.id ? drag.offset : null;

  const place: Record<`--${string}`, string> = {
    '--left': percent(left),
    '--width': percent(Math.max(right - left, 0.005)),
    '--dx': `${offset?.x ?? 0}px`,
    '--dy': `${offset?.y ?? 0}px`,
  };

  return (
    <button
      type="button"
      style={place}
      title={`${booking.guestName} · ${booking.partySize}`}
      className={cn(
        'absolute inset-y-1 left-(--left) z-10 flex w-(--width) cursor-grab touch-none items-center gap-1 overflow-hidden rounded-md border px-2 text-left text-xs select-none',
        BLOCK_TONES[booking.status],
        offset && 'z-30 translate-x-(--dx) translate-y-(--dy) cursor-grabbing shadow-lg',
      )}
      onPointerDown={(event) => drag.events.onPointerDown(event, booking)}
      onPointerMove={drag.events.onPointerMove}
      onPointerUp={drag.events.onPointerUp}
      onPointerCancel={drag.events.onPointerCancel}
    >
      <span className="truncate font-medium">{booking.guestName}</span>
      <span className="shrink-0 tabular-nums">
        {booking.partySize} · {time(new TZDate(booking.startsAt.getTime(), timezone))}
      </span>
    </button>
  );
};

/** The moment a click on a row's track points at, to the half hour. */
const momentAt = (event: MouseEvent<HTMLElement>, window: DayWindow) => {
  const box = event.currentTarget.getBoundingClientRect();
  const share = (event.clientX - box.left) / box.width;
  const span = window.to.getTime() - window.from.getTime();

  return snap(new Date(window.from.getTime() + share * span), 30);
};

/**
 * One row of the timeline: its name on the left, kept in view while the hours scroll, and its
 * bookings along the track. A click on the empty track books there at that time.
 */
export const TimelineRow = ({
  label,
  detail,
  hallId,
  tableId,
  heading = false,
  bookings,
  window,
  timezone,
  drag,
  onBook,
}: {
  label: ReactNode;
  detail?: ReactNode;
  hallId: string;
  tableId?: string;
  heading?: boolean;
  bookings: TableBooking[];
  window: DayWindow;
  timezone: string;
  drag: BlockDrag;
  onBook: ((startsAt: Date) => void) | null;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div
      className={cn('flex h-10 border-b', heading && 'bg-muted/40')}
      data-hall={hallId}
      {...(tableId ? { 'data-table': tableId } : {})}
    >
      <div
        className={cn(
          'sticky left-0 z-20 flex w-44 shrink-0 items-center gap-2 border-r bg-background px-3 text-sm',
          heading && 'bg-muted font-medium',
        )}
      >
        <span className="truncate">{label}</span>
        {detail && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{detail}</span>}
      </div>
      <div data-track className="relative min-w-0 flex-1">
        {onBook && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={t('book-here', 'Book here')}
            className="absolute inset-0 cursor-copy hover:bg-accent/40"
            onClick={(event) => onBook(momentAt(event, window))}
          />
        )}
        {bookings.map((booking) => (
          <Block
            key={booking.id}
            booking={booking}
            window={window}
            timezone={timezone}
            drag={drag}
          />
        ))}
      </div>
    </div>
  );
};

/** The hour lines under every row and, today, the line at the time now. */
export const TimelineGrid = ({ window }: { window: DayWindow }) => {
  const now = useNow();
  const showNow = now > window.from && now < window.to;
  const nowAt: Record<`--${string}`, string> = { '--left': percent(shareOf(window, now)) };

  return (
    <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 left-44 flex">
      {window.hours.map((hour) => (
        <div key={hour} className="flex-1 border-l border-border/60" />
      ))}
      {showNow && (
        <div style={nowAt} className="absolute inset-y-0 left-(--left) z-20 w-px bg-destructive" />
      )}
    </div>
  );
};

/** The hours along the top, as the property's clock reads them. */
export const TimelineHours = ({ window }: { window: DayWindow }) => (
  <div className="sticky top-0 z-30 flex h-8 border-b bg-background">
    <div className="sticky left-0 z-30 w-44 shrink-0 border-r bg-background" />
    <div className="flex min-w-0 flex-1">
      {window.hours.map((hour) => (
        <div
          key={hour}
          className="flex-1 border-l px-1.5 pt-1.5 text-xs text-muted-foreground tabular-nums"
        >
          {String(hour % 24).padStart(2, '0')}:00
        </div>
      ))}
    </div>
  </div>
);
