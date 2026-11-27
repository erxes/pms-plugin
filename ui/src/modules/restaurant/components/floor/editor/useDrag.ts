import type { Point } from '@pms/api/outline';
import { type PointerEvent, useRef } from 'react';

/**
 * Where a drag has got to: the pointer now and where it went down, in the plan's units, and how
 * far it went on screen.
 */
export interface DragAt {
  at: Point;
  from: Point;
  moved: { x: number; y: number };
}

interface Drag {
  pointerId: number;
  from: Point;
  client: { x: number; y: number };
  onMove: (drag: DragAt) => void;
  onEnd?: (moved: boolean) => void;
  moved: boolean;
}

/** A pointer's place in the plan's units, whatever the drawing's size and zoom on screen. */
export const pointIn = (svg: SVGSVGElement, event: { clientX: number; clientY: number }) => {
  const matrix = svg.getScreenCTM();

  if (!matrix) return null;

  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());

  return { x: point.x, y: point.y };
};

/** A press that moves less than this, in pixels, is a click. */
const CLICK = 3;

/**
 * Dragging on the drawing with a mouse, pen or finger: a table, its handles, a corner or the
 * view. The drawing keeps the pointer until it lifts, so a fast drag never loses its target.
 */
export const useDrag = () => {
  const drag = useRef<Drag | null>(null);

  /** Starts a drag from a press on anything inside the drawing. */
  const start = (event: PointerEvent, onMove: Drag['onMove'], onEnd?: Drag['onEnd']) => {
    const svg = event.currentTarget.closest('svg');
    const from = svg ? pointIn(svg, event) : null;

    if (!svg || !from || event.button !== 0) return;

    event.stopPropagation();
    svg.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      from,
      client: { x: event.clientX, y: event.clientY },
      onMove,
      onEnd,
      moved: false,
    };
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const current = drag.current;

    if (!current || current.pointerId !== event.pointerId) return;

    const moved = { x: event.clientX - current.client.x, y: event.clientY - current.client.y };
    const at = pointIn(event.currentTarget, event);

    current.moved ||= Math.hypot(moved.x, moved.y) >= CLICK;

    if (at && current.moved) current.onMove({ at, from: current.from, moved });
  };

  const end = () => {
    drag.current?.onEnd?.(drag.current.moved);
    drag.current = null;
  };

  return { start, events: { onPointerMove, onPointerUp: end, onPointerCancel: end } };
};
