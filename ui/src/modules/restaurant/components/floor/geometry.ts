import type { Point } from '@pms/api/outline';
import type { FloorTable } from '@/restaurant/types.ts';

/** Where a table stands, in the room's grid units, and how it is turned. */
export type Placement = Pick<FloorTable, 'kind' | 'x' | 'y' | 'width' | 'height' | 'rotation'>;

/** The part of the plan a drawing shows, in grid units. */
export interface View {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The box around some points, with a margin on every side. */
export const boundsOf = (points: Point[], margin: number): View => {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];

  return {
    x: left - margin,
    y: top - margin,
    width: Math.max(...xs) - left + margin * 2,
    height: Math.max(...ys) - top + margin * 2,
  };
};

/** Tables turn about their centre, and their label sits on it. */
export const centreOf = (table: Pick<Placement, 'x' | 'y' | 'width' | 'height'>) => ({
  cx: table.x + table.width / 2,
  cy: table.y + table.height / 2,
});

/** The walls as one path, corner to corner and closed. */
export const wallPath = (outline: Point[]) =>
  `${outline.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ')} Z`;
