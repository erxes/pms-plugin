import {
  type OutlineProblem,
  outlineProblem,
  type Point,
  PRESETS,
  type Preset,
  presetOutline,
  freeSpots,
  tableInRoom,
} from '@pms/api/outline';
import type { Fixture, Floor } from '@/restaurant/types.ts';

export type TableKind = Floor['tables'][number]['kind'];

/** A table on the drawing board: `key` names it while it is drawn, `id` once it is saved. */
export interface DraftTable {
  key: string;
  id?: string;
  name: string;
  kind: TableKind;
  seats: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

/** A corner of the room being drawn: `key` names it while it moves. */
export interface DraftCorner extends Point {
  key: string;
}

/**
 * The hall as the editor draws it: its name, the plan's size, the room's walls, its fixtures and
 * its tables.
 */
export interface Draft {
  name: string;
  bookable: boolean;
  width: number;
  depth: number;
  outline: DraftCorner[];
  fixtures: Fixture[];
  tables: DraftTable[];
}

/** New corners, each with its own key. */
export const cornersOf = (points: Point[]): DraftCorner[] =>
  points.map(({ x, y }) => ({ key: crypto.randomUUID(), x, y }));

/** The API's limit on the plan's sides and a table's place, in grid units. */
export const MAX_UNITS = 200;

export const draftOf = (floor: Floor): Draft => ({
  name: floor.name,
  bookable: floor.bookable,
  fixtures: floor.fixtures,
  width: floor.width,
  depth: floor.depth,
  // Saved corners are known by their place, so a draft of the same floor compares equal.
  outline: floor.outline.map(({ x, y }, index) => ({ key: `corner-${index}`, x, y })),
  tables: floor.tables.map(({ id, name, kind, seats, x, y, width, height, rotation }) => ({
    key: id,
    id,
    name,
    kind,
    seats,
    x,
    y,
    width,
    height,
    rotation,
  })),
});

export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

/** A table as the API takes it: whole units, on the plan, turned 0–359°. */
export const placed = (table: DraftTable, plan: { width: number; depth: number }) => {
  const width = clamp(table.width, 1, plan.width);
  const height = clamp(table.height, 1, plan.depth);

  // Free while drawn, so a drag follows the pointer; whole units once saved (`layoutOf`).
  return {
    ...table,
    width,
    height,
    x: clamp(table.x, 0, plan.width - width),
    y: clamp(table.y, 0, plan.depth - height),
    rotation: ((table.rotation % 360) + 360) % 360,
    seats: clamp(Math.round(table.seats), 1, 100),
  };
};

/** A box in whole grid units and degrees, as the API keeps it. */
const whole = <T extends { x: number; y: number; width: number; height: number; rotation: number }>(
  box: T,
): T => ({
  ...box,
  x: Math.round(box.x),
  y: Math.round(box.y),
  width: Math.max(1, Math.round(box.width)),
  height: Math.max(1, Math.round(box.height)),
  rotation: Math.round(box.rotation) % 360,
});

/** A corner where it can stand: on a whole grid point of the plan. */
export const snapped = (point: Point, plan: { width: number; depth: number }): Point => ({
  x: clamp(Math.round(point.x), 0, plan.width),
  y: clamp(Math.round(point.y), 0, plan.depth),
});

/**
 * The room drawn at a new plan size: its corners keep their place in proportion, so the walls
 * stay inside the plan. Tables stay where they stand; one left outside the room shows so.
 */
export const scaledOutline = (
  from: { outline: DraftCorner[]; width: number; depth: number },
  width: number,
  depth: number,
) => {
  const corners = from.outline.map((point) => ({
    key: point.key,
    x: Math.round((point.x * width) / from.width),
    y: Math.round((point.y * depth) / from.depth),
  }));

  // Corners that land on one point merge into one, the last with the first too.
  const merged = corners.filter(
    (point, index) =>
      index === 0 || point.x !== corners[index - 1]?.x || point.y !== corners[index - 1]?.y,
  );

  const [first] = merged;
  const last = merged.at(-1);

  return merged.length > 1 && first && last && first.x === last.x && first.y === last.y
    ? merged.slice(0, -1)
    : merged;
};

/** The plan's size as typed, a whole number of units the API takes. */
export const planSize = (value: number) => clamp(Math.round(value), 1, MAX_UNITS);

/** The walls' corners as the API takes them. */
const pointsOf = (outline: DraftCorner[]): Point[] => outline.map(({ x, y }) => ({ x, y }));

/** The preset the room is drawn as, if it is one. */
export const presetOf = (draft: Draft): Preset | null =>
  PRESETS.find(
    (preset) =>
      JSON.stringify(presetOutline(preset, draft.width, draft.depth)) ===
      JSON.stringify(pointsOf(draft.outline)),
  ) ?? null;

/** A wall split at its middle: the new corner's index, or null when the wall is too short. */
export const withCorner = (outline: DraftCorner[], wall: number) => {
  const from = outline[wall];
  const to = outline[(wall + 1) % outline.length];

  if (!from || !to) return null;

  const middle = { x: Math.round((from.x + to.x) / 2), y: Math.round((from.y + to.y) / 2) };

  if ((middle.x === from.x && middle.y === from.y) || (middle.x === to.x && middle.y === to.y)) {
    return null;
  }

  return {
    outline: outline.toSpliced(wall + 1, 0, { key: crypto.randomUUID(), ...middle }),
    index: wall + 1,
  };
};

/** Width, depth and seats a new table starts with. */
const SIZES = { square: [4, 4, 4], round: [4, 4, 4], rectangle: [8, 4, 6] } as const;

/** The first number no table is called yet, from `n` up. */
const freeName = (taken: Set<string>, n: number): string =>
  taken.has(`${n}`) ? freeName(taken, n + 1) : `${n}`;

/** A new table in the room, on the free spot nearest the plan's middle. */
export const newTable = (kind: TableKind, draft: Draft): DraftTable => {
  const [width, height, seats] = SIZES[kind];
  const taken = new Set(draft.tables.map((table) => table.name.toLowerCase()));
  const middle = { x: (draft.width - width) / 2, y: (draft.depth - height) / 2 };
  const away = (spot: Point) => Math.hypot(spot.x - middle.x, spot.y - middle.y);

  const [free] = freeSpots(
    { ...draft, outline: draft.outline },
    { width, height },
    draft.tables,
  ).toSorted((a, b) => away(a) - away(b));

  return placed(
    {
      key: crypto.randomUUID(),
      name: freeName(taken, draft.tables.length + 1),
      kind,
      seats,
      ...(free ?? { x: Math.round(middle.x), y: Math.round(middle.y) }),
      width,
      height,
      rotation: 0,
    },
    draft,
  );
};

/** The table whose label the API would refuse, empty or another table's, if there is one. */
export const badLabelOf = (draft: Draft) => {
  const seen = new Set<string>();

  return draft.tables.find((table) => {
    const label = table.name.trim().toLowerCase();
    const bad = !label || seen.has(label);

    seen.add(label);

    return bad;
  });
};

/** The tables not wholly inside the room's walls. */
export const outsideOf = (draft: Draft) =>
  draft.tables.filter((table) => !tableInRoom(draft.outline, table));

/** Why the draft can't be saved yet, first thing first. */
export type DraftProblem =
  | { kind: 'name' }
  | { kind: 'outline'; problem: OutlineProblem }
  | { kind: 'label'; table: DraftTable };

export const problemOf = (draft: Draft): DraftProblem | null => {
  if (!draft.name.trim()) return { kind: 'name' };

  const walls = outlineProblem(draft.outline, draft.width, draft.depth);

  if (walls) return { kind: 'outline', problem: walls };

  const label = badLabelOf(draft);

  // A table outside the walls is only marked, never in the way of a save.
  return label ? { kind: 'label', table: label } : null;
};

/** What `outlet.saveHall` takes: the hall and every table, with the ids of the saved ones. */
export const layoutOf = ({ id, version }: { id: string; version: number }, draft: Draft) => ({
  id,
  version,
  name: draft.name.trim(),
  bookable: draft.bookable,
  fixtures: draft.fixtures.map((fixture) => whole({ ...fixture, label: fixture.label.trim() })),
  width: draft.width,
  depth: draft.depth,
  outline: pointsOf(draft.outline),
  tables: draft.tables.map(({ key: _key, ...table }) =>
    whole({ ...table, name: table.name.trim() }),
  ),
});
