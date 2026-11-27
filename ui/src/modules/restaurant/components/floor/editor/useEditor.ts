import {
  footprintCorners,
  MIN_CORNERS,
  type Point,
  rectangle,
  type Preset,
  presetOutline,
} from '@pms/api/outline';
import { useState } from 'react';
import { boundsOf, type View } from '@/restaurant/components/floor/geometry.ts';
import type { Fixture, FixtureKind, Floor, Outlet } from '@/restaurant/types.ts';
import {
  cornersOf,
  type Draft,
  type DraftTable,
  draftOf,
  layoutOf,
  newTable,
  outsideOf,
  placed,
  planSize,
  problemOf,
  scaledOutline,
  snapped,
  type TableKind,
  withCorner,
} from './draft.ts';
import { newFixture, placedFixture } from './fixtureDraft.ts';

export type Selection =
  | { kind: 'table'; key: string }
  | { kind: 'fixture'; id: string }
  | { kind: 'corner'; index: number }
  | null;

/** The plan's room and tables, with a margin for the turn handle above a table at the top wall. */
const fitOf = (draft: Draft): View =>
  boundsOf(
    [
      ...rectangle(draft.width, draft.depth),
      ...draft.tables.flatMap((table) => footprintCorners(table)),
    ],
    2,
  );

/** Zooming stops at a seventh and at twice the fitted view. */
const ZOOM = { min: 0.15, max: 2 };

/** The part of the plan the canvas shows: the whole plan, until the member zooms or pans. */
const useView = (fit: View) => {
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

type Update = (change: (current: Draft) => Draft) => void;

type Select = (selection: Selection) => void;

/** Adding, changing and removing tables; a table added is picked. */
const tableChanges = (draft: Draft, update: Update, select: Select) => ({
  changeTable: (table: DraftTable) =>
    update((current) => ({
      ...current,
      tables: current.tables.map((each) =>
        each.key === table.key ? placed(table, current) : each,
      ),
    })),

  addTable: (kind: TableKind) => {
    const added = newTable(kind, draft);

    update((current) => ({ ...current, tables: [...current.tables, added] }));
    select({ kind: 'table', key: added.key });
  },

  removeTable: (key: string) => {
    update((current) => ({
      ...current,
      tables: current.tables.filter((each) => each.key !== key),
    }));
    select(null);
  },
});

/** Adding, changing, copying and removing fixtures; one added is picked. */
const fixtureChanges = (draft: Draft, update: Update, select: Select) => ({
  changeFixture: (fixture: Fixture) =>
    update((current) => ({
      ...current,
      fixtures: current.fixtures.map((each) =>
        each.id === fixture.id ? placedFixture(fixture, current) : each,
      ),
    })),

  addFixture: (kind: FixtureKind) => {
    const added = newFixture(kind, draft);

    update((current) => ({ ...current, fixtures: [...current.fixtures, added] }));
    select({ kind: 'fixture', id: added.id });
  },

  copyFixture: (fixture: Fixture) => {
    const copy = placedFixture(
      { ...fixture, id: crypto.randomUUID().slice(0, 12), x: fixture.x + 2, y: fixture.y + 2 },
      draft,
    );

    update((current) => ({ ...current, fixtures: [...current.fixtures, copy] }));
    select({ kind: 'fixture', id: copy.id });
  },

  removeFixture: (id: string) => {
    update((current) => ({
      ...current,
      fixtures: current.fixtures.filter((each) => each.id !== id),
    }));
    select(null);
  },
});

/** The room's corners: moved on the grid, added on a wall's middle, removed down to three. */
const wallChanges = (draft: Draft, update: Update, select: Select) => ({
  moveCorner: (index: number, point: Point) =>
    update((current) => ({
      ...current,
      outline: current.outline.map((each, at) =>
        at === index ? { ...each, ...snapped(point, current) } : each,
      ),
    })),

  /** Splits a wall at its middle and picks the new corner; null when the wall is too short. */
  addCorner: (wall: number) => {
    const added = withCorner(draft.outline, wall);

    if (!added) return null;

    update((current) => ({ ...current, outline: added.outline }));
    select({ kind: 'corner', index: added.index });

    return added.index;
  },

  removeCorner: (index: number) => {
    if (draft.outline.length <= MIN_CORNERS) return;

    update((current) => ({ ...current, outline: current.outline.toSpliced(index, 1) }));
    select(null);
  },

  applyPreset: (preset: Preset) =>
    update((current) => ({
      ...current,
      outline: cornersOf(presetOutline(preset, current.width, current.depth)),
    })),
});

/** The plan before its size was typed: the room scales from it, not from each number typed. */
type SizedFrom = Pick<Draft, 'outline' | 'width' | 'depth'>;

/**
 * The floor plan being drawn: the draft, what is picked on it and every change to it. Nothing
 * saves until Save; Discard puts the saved plan back.
 */
export const useEditor = (floor: Floor, outlet: Outlet) => {
  const saved = draftOf(floor);
  const [draft, setDraft] = useState(saved);
  const [selection, select] = useState<Selection>(null);
  // While the plan's size is typed, "4" on the way to "48" never squeezes the room.
  const [sizedFrom, setSizedFrom] = useState<SizedFrom | null>(null);
  const view = useView(fitOf(draft));

  const update: Update = (change) => {
    setSizedFrom(null);
    setDraft(change);
  };

  const resize = (width: number, depth: number) => {
    const from = sizedFrom ?? draft;
    const size = { width: planSize(width), depth: planSize(depth) };

    setSizedFrom(from);
    setDraft((current) => ({
      ...current,
      ...size,
      outline: scaledOutline(from, size.width, size.depth),
    }));
  };

  return {
    floor,
    outlet,
    draft,
    view,
    selection,
    select,
    dirty: JSON.stringify(layoutOf(floor, draft)) !== JSON.stringify(layoutOf(floor, saved)),
    problem: problemOf(draft),
    outside: new Set(outsideOf(draft).map((table) => table.key)),
    ...tableChanges(draft, update, select),
    ...fixtureChanges(draft, update, select),
    ...wallChanges(draft, update, select),
    /** Whether guests book the whole room, as a VIP or private room. */
    setBookable: (bookable: boolean) => update((current) => ({ ...current, bookable })),
    rename: (name: string) => setDraft((current) => ({ ...current, name })),
    resize,
    discard: () => {
      update(() => saved);
      select(null);
    },
  };
};

export type Editor = ReturnType<typeof useEditor>;
