import { useMutation } from '@tanstack/react-query';
import { useConfirm, useFormat, usePageHotkey } from 'erxes-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  CalendarDrag,
  DragCell,
  DragSource,
  Dragging,
  Drop,
  Grip,
} from '@/calendar/types/drag.ts';
import type { GridRoom } from '@/calendar/types/grid.ts';
import { dropOf } from '@/calendar/utils/drag.ts';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

/** How far the pointer goes before a press becomes a drag, so a click still opens the bar. */
const THRESHOLD = 4;

/** The night under the pointer, looking through the bars laid over it, and its room if any. */
const nightAt = (x: number, y: number) => {
  for (const element of document.elementsFromPoint(x, y)) {
    const { pmsDay: day, pmsRoom: roomId } = element instanceof HTMLElement ? element.dataset : {};

    if (day) return { day, roomId };
  }

  return null;
};

/** The room night under the pointer: where a bar may land. An unassigned row has no room. */
const cellAt = (x: number, y: number): DragCell | null => {
  const night = nightAt(x, y);

  return night?.roomId ? { day: night.day, roomId: night.roomId } : null;
};

interface Press {
  source: DragSource;
  grip: Grip;
  origin: string;
  x: number;
  y: number;
}

/** Saves a drop after the member confirms it, saying what will change. */
const useSaveDrop = (rooms: GridRoom[]) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { confirm } = useConfirm();
  const options = useConfirmLabels();
  const after = useAfterChange();
  const modify = useMutation(orpc.reservation.modify.mutationOptions(after));
  const move = useMutation(orpc.stay.move.mutationOptions(after));
  const extend = useMutation(orpc.stay.extend.mutationOptions(after));
  const roomOf = (id: string | null) => rooms.find((room) => room.id === id)?.number ?? '';
  const day = (value: string) => format.date(`${value}T00:00:00`);

  const messageOf = (drop: Drop, number: string) => {
    if (drop.kind === 'move') {
      return t('calendar-drag-move', 'Move {{number}} to room {{room}}?', {
        number,
        room: roomOf(drop.roomId),
      });
    }

    if (drop.kind === 'extend') {
      return t('calendar-drag-extend', 'Extend {{number}} to check out on {{checkOut}}?', {
        number,
        checkOut: day(drop.checkOut),
      });
    }

    return t(
      'calendar-drag-booking',
      'Change {{number}} to room {{room}}, {{checkIn}} to {{checkOut}}?',
      {
        number,
        room: roomOf(drop.roomId),
        checkIn: day(drop.checkIn),
        checkOut: day(drop.checkOut),
      },
    );
  };

  const run = (drop: Drop) => {
    if (drop.kind === 'move') move.mutate({ id: drop.id, roomId: drop.roomId });
    else if (drop.kind === 'extend') extend.mutate({ id: drop.id, checkOut: drop.checkOut });
    else modify.mutate(drop);
  };

  return (drop: Drop, number: string) =>
    void confirm({ message: messageOf(drop, number), options }).then(() => run(drop));
};

/**
 * Dragging a bar on the chart: its body moves a booking to other nights or another room, its
 * edges change the arrival or departure. A guest in house moves room or stays longer.
 */
export const useCalendarDrag = (rooms: GridRoom[]): CalendarDrag => {
  const [dragging, setDragging] = useState<Dragging | null>(null);
  const press = useRef<Press | null>(null);
  const held = useRef<Dragging | null>(null);
  const swallowClick = useRef(false);
  const save = useSaveDrop(rooms);

  const hold = (next: Dragging | null) => {
    held.current = next;
    setDragging(next);
  };

  const release = () => {
    press.current = null;
    hold(null);
  };

  // Escape puts the bar back where it was.
  usePageHotkey('escape', release, { when: () => held.current !== null });

  return {
    dragging,
    grip: (source, grip) => ({
      onPointerDown: (event) => {
        swallowClick.current = false;

        const fromButton = event.target instanceof Element && event.target.closest('button');
        const origin = nightAt(event.clientX, event.clientY);

        if (event.button !== 0 || event.pointerType === 'touch' || fromButton || !origin) return;

        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        press.current = {
          source,
          grip,
          origin: origin.day,
          x: event.clientX,
          y: event.clientY,
        };
      },
      onPointerMove: (event) => {
        const pressed = press.current;

        if (!pressed) return;

        const far = Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) >= THRESHOLD;

        if (!held.current && !far) return;

        const over = cellAt(event.clientX, event.clientY);
        const current = held.current?.over;

        if (over && (over.day !== current?.day || over.roomId !== current.roomId)) {
          hold({ source: pressed.source, grip: pressed.grip, origin: pressed.origin, over });
        }
      },
      onPointerUp: () => {
        const last = held.current;

        release();

        if (!last) return;

        swallowClick.current = true;

        const drop = dropOf(last);

        if (drop) save(drop, last.source.number);
      },
      onPointerCancel: release,
    }),
    onClickCapture: (event) => {
      if (!swallowClick.current) return;

      swallowClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
};
