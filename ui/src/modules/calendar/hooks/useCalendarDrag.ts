import { usePageHotkey } from 'erxes-ui';
import { useEffect, useRef, useState } from 'react';
import type { CalendarDrag, Dragging, Press } from '@/calendar/types/drag.ts';
import type { GridRoom } from '@/calendar/types/grid.ts';
import { dropOf } from '@/calendar/utils/drag.ts';
import { cellAt, nightAt } from '@/calendar/utils/dragCells.ts';
import { useSaveDrop } from './useSaveDrop.ts';

/** How far the pointer goes before a press becomes a drag, so a click still opens the bar. */
const THRESHOLD = 4;

/**
 * Dragging a bar on the chart: its body moves a booking to other nights or another room, its
 * edges change the arrival or departure. A guest in house moves room or stays longer.
 *
 * The window follows the pointer from the press on, so a fast move off the bar still drags. The
 * pointer is captured only once the bar moves, so a plain click still reaches the bar's link.
 */
export const useCalendarDrag = (rooms: GridRoom[]): CalendarDrag => {
  const [dragging, setDragging] = useState<Dragging | null>(null);
  const held = useRef<Dragging | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const swallowClick = useRef(false);
  const save = useSaveDrop(rooms);

  const hold = (next: Dragging | null) => {
    held.current = next;
    setDragging(next);
  };

  const release = () => {
    stop.current?.();
    hold(null);
  };

  // Escape puts the bar back where it was.
  usePageHotkey('escape', release, { when: () => held.current !== null });

  useEffect(() => () => stop.current?.(), []);

  const follow = (press: Press) => {
    const move = (event: PointerEvent) => {
      const far = Math.hypot(event.clientX - press.x, event.clientY - press.y) >= THRESHOLD;

      if (!held.current && !far) return;

      if (!press.element.hasPointerCapture(event.pointerId)) {
        press.element.setPointerCapture(event.pointerId);
      }

      const over = cellAt(event.clientX, event.clientY);
      const current = held.current?.over;

      if (over && (over.day !== current?.day || over.roomId !== current.roomId)) {
        hold({ source: press.source, grip: press.grip, origin: press.origin, over });
      }
    };

    const drop = () => {
      const last = held.current;

      release();

      if (!last) return;

      swallowClick.current = true;

      const change = dropOf(last);

      if (change) save(change, last.source.number);
    };

    stop.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', release);
      stop.current = null;
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', release);
  };

  return {
    dragging,
    grip: (source, grip) => ({
      onPointerDown: (event) => {
        swallowClick.current = false;

        const fromButton = event.target instanceof Element && event.target.closest('button');
        const origin = nightAt(event.clientX, event.clientY);

        if (event.button !== 0 || event.pointerType === 'touch' || fromButton || !origin) return;

        // An edge's press is its own: the bar's body does not start a move as well.
        event.stopPropagation();
        release();
        follow({
          source,
          grip,
          origin: origin.day,
          x: event.clientX,
          y: event.clientY,
          element: event.currentTarget,
        });
      },
    }),
    onClickCapture: (event) => {
      if (!swallowClick.current) return;

      swallowClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
};
