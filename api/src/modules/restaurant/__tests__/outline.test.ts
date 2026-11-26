import { describe, expect, it } from 'vite-plus/test';

import {
  footprintCorners,
  freeSpots,
  inRoom,
  MAX_CORNERS,
  MIN_CORNERS,
  outlineProblem,
  presetOutline,
  rectangle,
  tableInRoom,
  wallsOf,
} from '#/modules/restaurant/rules/outline.ts';

const at = (x: number, y: number) => ({ x, y });

/** Rounds away the float noise a turned corner carries, and the minus of a minus zero. */
const rounded = (points: { x: number; y: number }[]) =>
  points.map(({ x, y }) => at(Math.round(x * 1e6) / 1e6 + 0, Math.round(y * 1e6) / 1e6 + 0));

const L = presetOutline('l', 9, 6);
const triangle = [at(1, 1), at(9, 3), at(3, 8)];

/** A table of this size and place, unturned unless said. */
const table = (x: number, y: number, width: number, height: number, rotation = 0) => ({
  x,
  y,
  width,
  height,
  rotation,
});

describe('presetOutline', () => {
  it('draws each preset with its corners on whole units', () => {
    expect(presetOutline('rectangle', 9, 6)).toEqual(rectangle(9, 6));
    expect(L).toEqual([at(0, 0), at(5, 0), at(5, 3), at(9, 3), at(9, 6), at(0, 6)]);
    expect(presetOutline('u', 9, 6)).toEqual([
      at(0, 0),
      at(3, 0),
      at(3, 3),
      at(6, 3),
      at(6, 0),
      at(9, 0),
      at(9, 6),
      at(0, 6),
    ]);
    expect(presetOutline('t', 9, 6)).toEqual([
      at(0, 0),
      at(9, 0),
      at(9, 3),
      at(6, 3),
      at(6, 6),
      at(3, 6),
      at(3, 3),
      at(0, 3),
    ]);
  });

  it('falls back to the rectangle on a plan too small for the shape', () => {
    expect(presetOutline('l', 2, 6)).toEqual(rectangle(2, 6));
    expect(presetOutline('u', 3, 1)).toEqual(rectangle(3, 1));
    expect(presetOutline('l', 3, 2)).toEqual([
      at(0, 0),
      at(2, 0),
      at(2, 1),
      at(3, 1),
      at(3, 2),
      at(0, 2),
    ]);
  });

  it('closes the walls back to the first corner', () => {
    expect(wallsOf(triangle)).toEqual([
      [at(1, 1), at(9, 3)],
      [at(9, 3), at(3, 8)],
      [at(3, 8), at(1, 1)],
    ]);
  });
});

/** A room of this many corners, the floor a zigzag. */
const zigzag = (count: number) => [
  ...Array.from({ length: count - 2 }, (_, x) => at(x, x % 2)),
  at(count - 3, 5),
  at(0, 5),
];

describe('outlineProblem', () => {
  it('takes rooms from three to sixty-four corners', () => {
    expect(outlineProblem([at(0, 0), at(4, 0)], 9, 9)).toEqual({ kind: 'corners', count: 2 });
    expect(outlineProblem(triangle, 9, 9)).toBeNull();
    expect(outlineProblem(zigzag(MAX_CORNERS), 70, 9)).toBeNull();
    expect(outlineProblem(zigzag(MAX_CORNERS + 1), 70, 9)).toEqual({
      kind: 'corners',
      count: MAX_CORNERS + 1,
    });
    expect(MIN_CORNERS).toBe(3);
  });

  it('takes each preset and a room filling the whole plan', () => {
    for (const preset of ['rectangle', 'l', 'u', 't'] as const)
      expect(outlineProblem(presetOutline(preset, 9, 6), 9, 6)).toBeNull();
  });

  it('names a corner off the plan on any side', () => {
    for (const corner of [at(-1, 2), at(2, -1), at(10, 2), at(2, 7)])
      expect(outlineProblem([at(1, 1), at(8, 1), corner], 9, 6)).toEqual({
        kind: 'outside',
        corner,
      });
  });

  it('names a corner drawn twice', () => {
    expect(outlineProblem([at(0, 0), at(4, 0), at(4, 4), at(4, 0)], 9, 9)).toEqual({
      kind: 'repeated',
      corner: at(4, 0),
    });
  });

  it('refuses walls that cross, touch or fold back', () => {
    const crossing = { kind: 'crossing' };

    expect(outlineProblem([at(0, 0), at(4, 4), at(4, 0), at(0, 4)], 9, 9)).toEqual(crossing);
    expect(outlineProblem([at(0, 0), at(6, 0), at(6, 4), at(3, 0), at(0, 4)], 9, 9)).toEqual(
      crossing,
    );
    expect(outlineProblem([at(0, 0), at(4, 0), at(2, 0)], 9, 9)).toEqual(crossing);
    expect(outlineProblem([at(2, 0), at(0, 0), at(4, 0)], 9, 9)).toEqual(crossing);
    expect(outlineProblem([at(0, 0), at(4, 0), at(6, 0), at(6, 3), at(2, 0)], 9, 9)).toEqual(
      crossing,
    );
  });
});

describe('inRoom', () => {
  it('counts the walls and corners in', () => {
    for (const point of [at(4, 2), at(4, 4), at(0, 0), at(5, 1), at(7, 3), at(9, 6)])
      expect(inRoom(point.x > 4 ? L : rectangle(4, 4), point)).toBe(true);
  });

  it('tells inside from outside in a room with a notch', () => {
    const inside = [at(2, 2), at(2, 3), at(7, 4), at(1, 5)];
    const outside = [at(7, 2), at(-1, 3), at(10, 4), at(6, 1), at(4, 7), at(-1, 0)];

    expect(inside.map((point) => inRoom(L, point))).toEqual(inside.map(() => true));
    expect(outside.map((point) => inRoom(L, point))).toEqual(outside.map(() => false));
  });

  it('follows walls that slope', () => {
    const inside = [at(4, 4), at(6, 5), at(2, 3), at(3, 7)];
    const outside = [at(8, 6), at(2, 5), at(5, 1), at(6, 6), at(0, 1), at(9, 1)];

    expect(inside.map((point) => inRoom(triangle, point))).toEqual(inside.map(() => true));
    expect(outside.map((point) => inRoom(triangle, point))).toEqual(outside.map(() => false));
  });
});

describe('footprintCorners', () => {
  it('turns the corners about the centre', () => {
    expect(footprintCorners(table(1, 2, 4, 2))).toEqual([at(1, 2), at(5, 2), at(5, 4), at(1, 4)]);
    expect(rounded(footprintCorners(table(1, 2, 4, 2, 90)))).toEqual([
      at(4, 1),
      at(4, 5),
      at(2, 5),
      at(2, 1),
    ]);
    expect(rounded(footprintCorners(table(1, 2, 4, 2, 30)))).toEqual([
      at(1.767949, 1.133975),
      at(5.232051, 3.133975),
      at(4.232051, 4.866025),
      at(0.767949, 2.866025),
    ]);
  });
});

describe('tableInRoom', () => {
  it('takes a table inside or standing against a wall', () => {
    const room = rectangle(10, 8);

    for (const placed of [table(3, 3, 2, 2), table(0, 0, 10, 8), table(8, 6, 2, 2)])
      expect(tableInRoom(room, placed)).toBe(true);

    expect(tableInRoom(room, table(0, 1, 4, 2, 90))).toBe(true);
    expect(tableInRoom(room, table(-1, 3, 4, 2, 90))).toBe(true);
    expect(tableInRoom(room, table(7, 3, 4, 2, 90))).toBe(true);
  });

  it('refuses a table through a wall or outside the room', () => {
    const room = rectangle(10, 8);

    for (const placed of [
      table(-1, 3, 2, 2),
      table(9, 3, 2, 2),
      table(3, -1, 2, 2),
      table(3, 7, 2, 2),
      table(12, 3, 2, 2),
      table(0, 0, 4, 2, 90),
      table(-2, 3, 4, 2, 90),
    ])
      expect(tableInRoom(room, placed)).toBe(false);
  });

  it('refuses a table over the corner of a notch', () => {
    expect(tableInRoom(L, table(4, 2, 2, 2))).toBe(false);
    expect(tableInRoom(L, table(3, 1, 2, 2))).toBe(true);
    expect(tableInRoom(L, table(5, 3, 2, 2))).toBe(true);
    expect(tableInRoom(L, table(4, 2, 2, 2, 45))).toBe(false);
    expect(tableInRoom(L, table(2, 1, 2, 2, 45))).toBe(true);
  });

  it('refuses a table a sloping wall runs through', () => {
    expect(tableInRoom(triangle, table(3, 3, 2, 2))).toBe(true);
    expect(tableInRoom(triangle, table(5, 4, 2, 2))).toBe(false);
    expect(tableInRoom(triangle, table(2, 4, 2, 2))).toBe(false);
  });
});

describe('freeSpots', () => {
  const square = { width: 2, height: 2 };

  it('lists every spot row by row, the far wall included', () => {
    expect([...freeSpots({ outline: rectangle(4, 3), width: 4, depth: 3 }, square, [])]).toEqual([
      at(0, 0),
      at(1, 0),
      at(2, 0),
      at(0, 1),
      at(1, 1),
      at(2, 1),
    ]);
  });

  it('keeps the gap from the walls', () => {
    expect([...freeSpots({ outline: rectangle(6, 4), width: 6, depth: 4 }, square, [], 1)]).toEqual(
      [at(1, 1), at(2, 1), at(3, 1)],
    );
  });

  it('keeps the gap from the tables standing', () => {
    const wide = { outline: rectangle(12, 4), width: 12, depth: 4 };
    const deep = { outline: rectangle(4, 12), width: 4, depth: 12 };
    const standing = { width: 2, height: 2 };

    expect([...freeSpots(wide, square, [{ ...standing, x: 5, y: 1 }], 1)]).toEqual(
      [1, 2, 8, 9].map((x) => at(x, 1)),
    );
    expect([...freeSpots(deep, square, [{ ...standing, x: 1, y: 5 }], 1)]).toEqual(
      [1, 2, 8, 9].map((y) => at(1, y)),
    );
    expect([...freeSpots(wide, square, [{ ...standing, x: 4, y: 0 }])]).toEqual([
      ...[0, 1, 2, 6, 7, 8, 9, 10].map((x) => at(x, 0)),
      ...[0, 1, 2, 6, 7, 8, 9, 10].map((x) => at(x, 1)),
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((x) => at(x, 2)),
    ]);
  });
});
