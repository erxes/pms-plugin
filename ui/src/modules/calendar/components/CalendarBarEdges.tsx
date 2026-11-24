import type { CalendarDrag, DragSource, Grip } from '@/calendar/types/drag.ts';

const EDGES: Record<Exclude<Grip, 'move'>, string> = {
  start: 'absolute inset-y-0 left-0 z-10 w-1.5 cursor-ew-resize rounded-l hover:bg-foreground/20',
  end: 'absolute inset-y-0 right-0 z-10 w-1.5 cursor-ew-resize rounded-r hover:bg-foreground/20',
};

/** The grips at a bar's ends: a booking's ends both move; a guest in house can only stay longer. */
export const CalendarBarEdges = ({ drag, source }: { drag: CalendarDrag; source: DragSource }) => (
  <>
    {source.kind === 'booking' && (
      <span aria-hidden className={EDGES.start} {...drag.grip(source, 'start')} />
    )}
    <span aria-hidden className={EDGES.end} {...drag.grip(source, 'end')} />
  </>
);
