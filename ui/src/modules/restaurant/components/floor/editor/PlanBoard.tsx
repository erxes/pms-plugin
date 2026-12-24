import type { Point } from '@pms/api/outline';
import type { PointerEvent, ReactNode } from 'react';
import { Room } from '@/restaurant/components/floor/Room.tsx';
import type { Start } from './BoxMark.tsx';
import type { PlanSize } from './box.ts';
import { pointIn, useDrag } from './useDrag.ts';
import type { BoardView } from './useView.ts';

/**
 * A plan's drawing board, fitted to its box. The wheel zooms at the pointer, dragging the empty
 * floor pans, and a press on it or Escape lets go of what was picked. `children` draws what
 * stands on the plan and gets `start`, which drags it.
 */
export const PlanBoard = ({
  view,
  plan,
  outline,
  label,
  invalid = false,
  ground,
  onUnpick,
  children,
}: {
  view: BoardView;
  plan: PlanSize;
  outline: Point[];
  label: string;
  invalid?: boolean;
  /** Drawn in place of the floor and walls. */
  ground?: ReactNode;
  onUnpick: () => void;
  children: (start: Start) => ReactNode;
}) => {
  const { start, events } = useDrag();

  // A press on the empty floor lets go of what was picked; a drag moves the view.
  const pan = (event: PointerEvent<SVGSVGElement>) => {
    const matrix = event.currentTarget.getScreenCTM();
    const from = view.view;

    if (!matrix) return;

    start(
      event,
      ({ moved }) =>
        view.panTo({ ...from, x: from.x - moved.x / matrix.a, y: from.y - moved.y / matrix.d }),
      (moved) => {
        if (!moved) onUnpick();
      },
    );
  };

  // The wheel zooms here instead of scrolling the page, so its listener can't be passive.
  const wheel = (box: HTMLDivElement | null) => {
    if (!box) return;

    const onWheel = (event: WheelEvent) => {
      const svg = box.querySelector('svg');
      const at = svg ? pointIn(svg, event) : null;

      if (!at) return;

      event.preventDefault();
      view.zoomAt(Math.exp(event.deltaY * 0.0015), at);
    };

    box.addEventListener('wheel', onWheel, { passive: false });

    return () => box.removeEventListener('wheel', onWheel);
  };

  return (
    <div ref={wheel} className="size-full">
      <Room
        outline={outline}
        view={view.view}
        plan={plan}
        label={label}
        invalid={invalid}
        ground={ground}
        onPointerDown={pan}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onUnpick();
        }}
        {...events}
      >
        {children(start)}
      </Room>
    </div>
  );
};
