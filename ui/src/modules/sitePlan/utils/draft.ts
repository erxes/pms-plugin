import { freeSpots, rectangle } from '@pms/api/outline';
import {
  type Box,
  MAX_UNITS,
  onPlan,
  type PlanSize,
  whole,
} from '@/restaurant/components/floor/editor/box.ts';
import type {
  House,
  HouseKind,
  Landmark,
  LandmarkKind,
  SitePlan,
  SiteRoom,
} from '@/sitePlan/types.ts';

/** The land as the editor draws it. */
export type SiteDraft = Pick<SitePlan, 'width' | 'depth' | 'landmarks' | 'places'>;

export const draftOf = ({ width, depth, landmarks, places }: SitePlan): SiteDraft => ({
  width,
  depth,
  landmarks,
  places,
});

/** Width and depth a room starts with on the plan. */
const HOUSE_SIZES = { house: [4, 3], ger: [3, 3] } as const satisfies Record<
  HouseKind,
  readonly [number, number]
>;

/** Width and depth a new landmark starts with. */
const LANDMARK_SIZES = {
  building: [8, 5],
  gate: [4, 1],
  parking: [8, 4],
  campfire: [2, 2],
  trees: [6, 4],
  water: [12, 5],
  road: [16, 2],
  area: [14, 10],
  text: [8, 2],
} as const satisfies Record<LandmarkKind, readonly [number, number]>;

/** Landmarks other things stand on, drawn under them. */
const GROUND: ReadonlySet<LandmarkKind> = new Set(['area', 'water', 'road']);

/** Landmarks a house may stand on. */
const OPEN: ReadonlySet<LandmarkKind> = new Set(['area', 'text']);

const layerOf = ({ kind }: Landmark) => (kind === 'area' ? 0 : GROUND.has(kind) ? 1 : 2);

/** Areas first, then water and roads, so the rest stands on them. */
export const layered = (landmarks: Landmark[]) =>
  landmarks.toSorted((a, b) => layerOf(a) - layerOf(b));

/** A new landmark in the middle of the land. */
export const newLandmark = (kind: LandmarkKind, plan: PlanSize): Landmark => {
  const [width, height] = LANDMARK_SIZES[kind];

  return whole(
    {
      id: crypto.randomUUID().slice(0, 12),
      kind,
      x: (plan.width - width) / 2,
      y: (plan.depth - height) / 2,
      width,
      height,
      rotation: 0,
      label: '',
    },
    plan,
  );
};

/** Free places for a box this size on land this deep, row by row from the top left. */
const spotsOn = (width: number, depth: number, size: PlanSize, standing: Box[]) =>
  freeSpots(
    { outline: rectangle(width, depth), width, depth },
    { width: size.width, height: size.depth },
    standing,
    1,
  );

/**
 * The land with these rooms on it, in rows on free ground. The land grows deeper when it is full,
 * up to the largest plan; rooms past that stay without a place.
 */
export const withRooms = (
  draft: SiteDraft,
  rooms: Pick<SiteRoom, 'id'>[],
  kind: HouseKind,
): SiteDraft => {
  const [width, height] = HOUSE_SIZES[kind];
  const size = { width, depth: height };
  const places = [...draft.places];
  // The spots are found one at a time, so each room added here keeps the next one clear of it.
  const standing: Box[] = [...draft.landmarks.filter((each) => !OPEN.has(each.kind)), ...places];
  let depth = draft.depth;
  let spots = spotsOn(draft.width, depth, size, standing);

  for (const room of rooms) {
    let spot = spots.next();

    while (spot.done && depth < MAX_UNITS) {
      depth = Math.min(MAX_UNITS, depth + height + 1);
      spots = spotsOn(draft.width, depth, size, standing);
      spot = spots.next();
    }

    if (spot.done) break;

    const place = { roomId: room.id, kind, ...spot.value, width, height, rotation: 0 };

    places.push(place);
    standing.push(place);
  }

  return { ...draft, depth, places };
};

/** Everything on the land as it is now sized. */
export const settled = (draft: SiteDraft): SiteDraft => ({
  ...draft,
  landmarks: draft.landmarks.map((landmark) => onPlan(landmark, draft)),
  places: draft.places.map((place) => onPlan(place, draft)),
});

/** What `sitePlan.save` takes of the draft. */
export const layoutOf = (draft: SiteDraft): SiteDraft => ({
  width: draft.width,
  depth: draft.depth,
  landmarks: draft.landmarks.map((landmark) =>
    whole({ ...landmark, label: landmark.label.trim() }, draft),
  ),
  places: draft.places.map((place) => whole(place, draft)),
});

/** The rooms with no place on the plan. */
export const unplacedOf = <T extends Pick<SiteRoom, 'id'>>(rooms: T[], places: House[]) => {
  const placed = new Set(places.map(({ roomId }) => roomId));

  return rooms.filter((room) => !placed.has(room.id));
};

/** Rooms by building, rooms of no building last. */
export const byBuilding = <T extends Pick<SiteRoom, 'building'>>(rooms: T[]) =>
  [...Map.groupBy(rooms, (room) => room.building)]
    .map(([building, inside]) => ({ building, rooms: inside }))
    .toSorted((a, b) => Number(!a.building) - Number(!b.building));
