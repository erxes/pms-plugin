import { useOpenRecord } from 'erxes-ui';
import { type PointerEvent, useRef, useState } from 'react';
import { useAccess } from '~/lib/access.tsx';
import { RECORDS } from '~/lib/records.ts';
import { type DayWindow, minutesIn } from '@/restaurant/components/bookings/bookingTime.ts';
import { useUpdateBooking } from '@/restaurant/hooks/useBookings.ts';
import type { TableBooking } from '@/restaurant/types.ts';

/** Bookings that still hold their tables move; the others only open. */
const MOVABLE: ReadonlySet<string> = new Set(['requested', 'booked', 'seated']);

/** A press that moves less than this, in pixels, is a click. */
const CLICK = 4;

/** Dragged bookings move in steps of this many minutes. */
const STEP = 15;

interface Held {
  pointerId: number;
  booking: TableBooking;
  x: number;
  y: number;
  width: number;
  moved: boolean;
}

/**
 * The table row under the pointer, as its `data-table` and `data-hall` name it. The dragged block
 * sits under the pointer itself and inside the row it came from, so it is looked through.
 */
const rowAt = (x: number, y: number, dragged: Element) => {
  const row = document
    .elementsFromPoint(x, y)
    .find((element) => !dragged.contains(element))
    ?.closest<HTMLElement>('[data-table]');

  return row ? { tableId: row.dataset.table ?? '', hallId: row.dataset.hall ?? '' } : null;
};

/**
 * Dragging a booking along the timeline moves its time in quarter hours; dropping a one-table
 * booking on another table's row moves it there. A click opens it in core's side panel.
 */
export const useBlockDrag = (window: DayWindow) => {
  const movable = useAccess().can('pms.table_booking.manage');
  const held = useRef<Held | null>(null);
  const [offset, setOffset] = useState<{ id: string; x: number; y: number } | null>(null);
  const update = useUpdateBooking();
  const { open } = useOpenRecord();

  const onPointerDown = (event: PointerEvent<HTMLElement>, booking: TableBooking) => {
    const track = event.currentTarget.closest('[data-track]');

    if (event.button !== 0 || !track) return;

    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    held.current = {
      pointerId: event.pointerId,
      booking,
      x: event.clientX,
      y: event.clientY,
      width: track.getBoundingClientRect().width,
      moved: false,
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = held.current;

    if (!current || current.pointerId !== event.pointerId) return;

    const [x, y] = [event.clientX - current.x, event.clientY - current.y];

    current.moved ||= Math.hypot(x, y) >= CLICK;

    if (current.moved) setOffset({ id: current.booking.id, x, y });
  };

  const drop = (current: Held, event: PointerEvent<HTMLElement>) => {
    const { booking } = current;

    if (!movable || !MOVABLE.has(booking.status)) return;

    const minutes = ((event.clientX - current.x) / current.width) * minutesIn(window);
    const shift = Math.round(minutes / STEP) * STEP * 60_000;
    const target = rowAt(event.clientX, event.clientY, event.currentTarget);
    const [only] = booking.tableIds;

    const moveTable =
      target &&
      only &&
      booking.tableIds.length === 1 &&
      target.hallId === booking.hallId &&
      target.tableId !== only;

    if (shift === 0 && !moveTable) return;

    update.mutate({
      id: booking.id,
      startsAt: new Date(booking.startsAt.getTime() + shift),
      endsAt: new Date(booking.endsAt.getTime() + shift),
      ...(moveTable ? { tableIds: [target.tableId] } : {}),
    });
  };

  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const current = held.current;

    held.current = null;
    setOffset(null);

    if (!current || current.pointerId !== event.pointerId) return;

    if (current.moved) drop(current, event);
    else open({ contentType: RECORDS.tableBooking.type, contentId: current.booking.id });
  };

  return {
    offset,
    events: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: () => {
        held.current = null;
        setOffset(null);
      },
    },
  };
};

export type BlockDrag = ReturnType<typeof useBlockDrag>;
