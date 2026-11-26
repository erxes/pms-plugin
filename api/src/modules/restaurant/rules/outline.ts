/**
 * A hall's room as staff draw it: a polygon of grid points, its walls the edges between them.
 * Plain geometry with no runtime imports, so the floor plan editor checks a room the way the API does.
 */

/** A corner of the room, in grid units from the floor plan's top-left. */
export interface Point {
  x: number;
  y: number;
}

/** Where a table stands: its top-left corner and size in grid units, turned about its centre. */
export interface Footprint {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

export const MIN_CORNERS = 3;

export const MAX_CORNERS = 64;

/** Why an outline isn't a room. */
export type OutlineProblem =
  | { kind: 'corners'; count: number }
  | { kind: 'outside'; corner: Point }
  | { kind: 'repeated'; corner: Point }
  | { kind: 'crossing' };

/** The plain room: the rectangle of the hall's width and depth. */
export const rectangle = (width: number, depth: number): Point[] => [
  { x: 0, y: 0 },
  { x: width, y: 0 },
  { x: width, y: depth },
  { x: 0, y: depth },
];

/** Room shapes to start from, drawn in the hall's width and depth. */
export const PRESETS = ['rectangle', 'l', 'u', 't'] as const;

export type Preset = (typeof PRESETS)[number];

/**
 * A shape as a room of this size: an L lacks its top-right quarter, a U the middle of its top,
 * a T the bottom corners beside its stem. A room too small for the shape stays a rectangle.
 */
export const presetOutline = (preset: Preset, width: number, depth: number): Point[] => {
  const third = Math.round(width / 3);
  const half = Math.round(width / 2);
  const middle = Math.round(depth / 2);

  if (preset === 'rectangle' || width < 3 || depth < 2) return rectangle(width, depth);

  if (preset === 'l') {
    return [
      { x: 0, y: 0 },
      { x: half, y: 0 },
      { x: half, y: middle },
      { x: width, y: middle },
      { x: width, y: depth },
      { x: 0, y: depth },
    ];
  }

  if (preset === 'u') {
    return [
      { x: 0, y: 0 },
      { x: third, y: 0 },
      { x: third, y: middle },
      { x: width - third, y: middle },
      { x: width - third, y: 0 },
      { x: width, y: 0 },
      { x: width, y: depth },
      { x: 0, y: depth },
    ];
  }

  return [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: middle },
    { x: width - third, y: middle },
    { x: width - third, y: depth },
    { x: third, y: depth },
    { x: third, y: middle },
    { x: 0, y: middle },
  ];
};

/** The walls: each corner to the next, the last back to the first. */
export const wallsOf = (outline: Point[]): [Point, Point][] =>
  outline.map((corner, index) => [corner, outline[(index + 1) % outline.length] ?? corner]);

/** Rounding room for turned tables, whose corners are not whole units. */
const EPSILON = 1e-7;

/** Twice the area of the triangle `abc`: its sign says which side of the line `ab` `c` is on. */
const cross = (a: Point, b: Point, c: Point) =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** Which side of the line `ab` the point `c` is on: 1, -1, or 0 on the line. */
const side = (a: Point, b: Point, c: Point) => {
  const offset = cross(a, b, c);

  return Math.abs(offset) < EPSILON ? 0 : Math.sign(offset);
};

/** `point`, on the line through `a` and `b`, lies between them. */
const between = (a: Point, point: Point, b: Point) =>
  Math.min(a.x, b.x) - EPSILON <= point.x &&
  point.x <= Math.max(a.x, b.x) + EPSILON &&
  Math.min(a.y, b.y) - EPSILON <= point.y &&
  point.y <= Math.max(a.y, b.y) + EPSILON;

const onWall = ([a, b]: [Point, Point], point: Point) =>
  side(a, b, point) === 0 && between(a, point, b);

/**
 * Whether the walls `ab` and `cd`, which share no corner, cross or touch: each has its ends on
 * different sides of the other's line, or one end on it. Two walls along one line overlap only
 * where a wall next to one of them leaves the line, and that wall touches the other.
 */
const meet = ([a, b]: [Point, Point], [c, d]: [Point, Point]) =>
  side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);

const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;

/**
 * The first reason the outline can't be the room of a `width` × `depth` floor plan, or null:
 * too few or too many corners, a corner off the plan or drawn twice, or walls that cross,
 * touch or fold back on each other.
 */
export const outlineProblem = (
  outline: Point[],
  width: number,
  depth: number,
): OutlineProblem | null => {
  if (outline.length < MIN_CORNERS || outline.length > MAX_CORNERS) {
    return { kind: 'corners', count: outline.length };
  }

  const off = outline.find(({ x, y }) => x < 0 || y < 0 || x > width || y > depth);

  if (off) return { kind: 'outside', corner: off };

  const twice = outline.find((corner, index) =>
    outline.slice(index + 1).some((other) => same(corner, other)),
  );

  if (twice) return { kind: 'repeated', corner: twice };

  const walls = wallsOf(outline);
  const last = walls.length - 1;

  for (const [index, wall] of walls.entries()) {
    for (const [other, next] of walls.entries()) {
      if (other <= index) continue;

      const follows = other === index + 1;

      if (!follows && !(index === 0 && other === last)) {
        if (meet(wall, next)) return { kind: 'crossing' };

        continue;
      }

      // Walls side by side share a corner: neither may fold back over the other.
      const [before, after] = follows ? [wall, next] : [next, wall];

      if (onWall(before, after[1]) || onWall(after, before[0])) return { kind: 'crossing' };
    }
  }

  return null;
};

/** Whether the point is in the room, its walls included. */
export const inRoom = (outline: Point[], point: Point) => {
  let inside = false;

  for (const wall of wallsOf(outline)) {
    if (onWall(wall, point)) return true;

    const [a, b] = wall;

    if (a.y > point.y !== b.y > point.y) {
      const crossing = a.x + ((point.y - a.y) * (b.x - a.x)) / (b.y - a.y);

      if (point.x < crossing) inside = !inside;
    }
  }

  return inside;
};

/** The corners of a table's footprint, turned about its centre as the floor plan draws it. */
export const footprintCorners = ({ x, y, width, height, rotation }: Footprint): Point[] => {
  const centre = { x: x + width / 2, y: y + height / 2 };
  const turn = (rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];

  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ].map((corner) => {
    const [dx, dy] = [corner.x - centre.x, corner.y - centre.y];

    return { x: centre.x + dx * cos - dy * sin, y: centre.y + dx * sin + dy * cos };
  });
};

/**
 * Whether a wall runs through the inside of a footprint: the part of the wall within it has its
 * middle strictly inside. A footprint's corners go clockwise on the plan, so its inside is on
 * the positive side of each edge. A wall the table only stands against doesn't. A wall that
 * misses the footprint leaves no stretch, and the middle of none is outside an edge.
 */
const throughFootprint = (corners: Point[], [a, b]: [Point, Point]) => {
  let [from, to] = [0, 1];
  const edges = wallsOf(corners);

  for (const [c, d] of edges) {
    const [fromA, fromB] = [cross(c, d, a), cross(c, d, b)];
    // Where the wall's line crosses this edge's line, as a share of the way from a to b.
    const at = fromA / (fromA - fromB);

    if (fromA < 0) from = Math.max(from, at);

    if (fromB < 0) to = Math.min(to, at);
  }

  const halfway = (from + to) / 2;
  const middle = { x: a.x + (b.x - a.x) * halfway, y: a.y + (b.y - a.y) * halfway };

  return edges.every(([c, d]) => side(c, d, middle) > 0);
};

/**
 * Whether the table stands in the room: its centre inside, and no wall through it, so all of
 * it is inside. A table may stand against a wall or in a corner.
 */
export const tableInRoom = (outline: Point[], table: Footprint) => {
  const corners = footprintCorners(table);
  const centre = { x: table.x + table.width / 2, y: table.y + table.height / 2 };

  return (
    inRoom(outline, centre) && !wallsOf(outline).some((wall) => throughFootprint(corners, wall))
  );
};

/** Whether two boxes come closer than `gap`; a turned table counts by its unturned box. */
const crowds = (a: Omit<Footprint, 'rotation'>, b: Omit<Footprint, 'rotation'>, gap: number) =>
  a.x < b.x + b.width + gap &&
  b.x < a.x + a.width + gap &&
  a.y < b.y + b.height + gap &&
  b.y < a.y + a.height + gap;

/**
 * Where a table of this size can stand in the room, unturned, `gap` units clear of the walls and
 * the tables standing: every whole-unit spot, the top row first, left to right, found as it is
 * asked for, so taking the first stops there. A spot whose table would reach past the plan's
 * edge has a wall through it, so the room check drops it.
 */
export function* freeSpots(
  room: { outline: Point[]; width: number; depth: number },
  size: { width: number; height: number },
  standing: Omit<Footprint, 'rotation'>[],
  gap = 0,
): Generator<Point, void, undefined> {
  for (let y = 0; y < room.depth; y += 1) {
    for (let x = 0; x < room.width; x += 1) {
      const clear =
        !standing.some((table) => crowds(table, { x, y, ...size }, gap)) &&
        tableInRoom(room.outline, {
          x: x - gap,
          y: y - gap,
          width: size.width + gap * 2,
          height: size.height + gap * 2,
          rotation: 0,
        });

      if (clear) yield { x, y };
    }
  }
}
