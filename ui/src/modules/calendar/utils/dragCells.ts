import type { DragCell } from '@/calendar/types/drag.ts';

/** The night under the pointer, looking through the bars laid over it, and its room if any. */
export const nightAt = (x: number, y: number) => {
  for (const element of document.elementsFromPoint(x, y)) {
    const { pmsDay: day, pmsRoom: roomId } = element instanceof HTMLElement ? element.dataset : {};

    if (day) return { day, roomId };
  }

  return null;
};

/** The room night under the pointer: where a bar may land. An unassigned row has no room. */
export const cellAt = (x: number, y: number): DragCell | null => {
  const night = nightAt(x, y);

  return night?.roomId ? { day: night.day, roomId: night.roomId } : null;
};
