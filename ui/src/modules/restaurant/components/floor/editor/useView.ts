import type { Point } from '@pms/api/outline';
import { useState } from 'react';
import type { View } from '@/restaurant/components/floor/geometry.ts';

/** Zooming stops at a seventh and at twice the fitted view. */
const ZOOM = { min: 0.15, max: 2 };

/** The part of the plan the canvas shows: the whole plan, until the member zooms or pans. */
export const useView = (fit: View) => {
  const [zoomed, setZoomed] = useState<View | null>(null);
  const view = zoomed ?? fit;

  const zoomAt = (factor: number, at: Point) => {
    const now = view.width / fit.width;
    const next = Math.min(ZOOM.max, Math.max(ZOOM.min, now * factor));
    const scale = next / now;

    setZoomed({
      x: at.x - (at.x - view.x) * scale,
      y: at.y - (at.y - view.y) * scale,
      width: view.width * scale,
      height: view.height * scale,
    });
  };

  return {
    view,
    zoomAt,
    zoomBy: (factor: number) =>
      zoomAt(factor, { x: view.x + view.width / 2, y: view.y + view.height / 2 }),
    panTo: setZoomed,
    fit: () => setZoomed(null),
    fitted: zoomed === null,
  };
};

export type BoardView = ReturnType<typeof useView>;
