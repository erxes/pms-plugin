import { describe, expect, it } from 'vite-plus/test';
import type { House, Landmark } from '@/sitePlan/types.ts';
import {
  byBuilding,
  layered,
  layoutOf,
  newLandmark,
  settled,
  unplacedOf,
  withRooms,
} from '@/sitePlan/utils/draft.ts';

const landmark = (id: string, kind: Landmark['kind'], box: Partial<Landmark> = {}): Landmark => ({
  id,
  kind,
  x: 0,
  y: 0,
  width: 4,
  height: 4,
  rotation: 0,
  label: '',
  ...box,
});

const house = (roomId: string, box: Partial<House> = {}): House => ({
  roomId,
  kind: 'house',
  x: 0,
  y: 0,
  width: 4,
  height: 3,
  rotation: 0,
  ...box,
});

const roomsOf = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ id: `r${index}` }));

const land = { width: 20, depth: 10, landmarks: [], places: [] };

type Box = Pick<House, 'x' | 'y' | 'width' | 'height'>;

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const clashes = (boxes: Box[]) =>
  boxes.flatMap((a, index) => boxes.slice(index + 1).filter((b) => overlap(a, b)));

describe('placing rooms on the land', () => {
  it('stands each on free ground, clear of the houses and landmarks there', () => {
    const river = landmark('river', 'water', { width: 20, height: 3 });
    const there = house('old', { x: 0, y: 5 });
    const draft = withRooms({ ...land, landmarks: [river], places: [there] }, roomsOf(3), 'ger');

    expect(draft.places.map(({ roomId, kind }) => [roomId, kind])).toEqual([
      ['old', 'house'],
      ['r0', 'ger'],
      ['r1', 'ger'],
      ['r2', 'ger'],
    ]);
    expect(clashes([river, ...draft.places])).toEqual([]);
    expect(settled(draft)).toEqual(draft);
    expect(draft.depth).toBe(10);
  });

  it('lets a house stand on an area', () => {
    const area = landmark('area', 'area', { width: 20, height: 10 });
    const draft = withRooms({ ...land, landmarks: [area] }, roomsOf(1), 'house');

    expect(draft).toMatchObject({ depth: 10, places: [{ roomId: 'r0', width: 4, height: 3 }] });
  });

  it('makes full land deeper, and keeps every house on it', () => {
    const draft = withRooms(land, roomsOf(30), 'house');

    expect(draft.places).toHaveLength(30);
    expect(draft.depth).toBeGreaterThan(10);
    expect(clashes(draft.places)).toEqual([]);
    expect(settled(draft)).toEqual(draft);
  });

  it('leaves out the rooms the largest land has no ground for', () => {
    const rooms = roomsOf(100);
    const draft = withRooms({ ...land, width: 8 }, rooms, 'house');

    expect(draft.depth).toBe(200);
    expect(draft.places.length).toBeGreaterThan(0);
    expect(unplacedOf(rooms, draft.places)).toEqual(rooms.slice(draft.places.length));
    expect(draft.places.length).toBeLessThan(100);
  });
});

describe('the landmarks', () => {
  it('starts one in the middle of the land, on whole units', () => {
    expect(newLandmark('campfire', { width: 21, depth: 10 })).toMatchObject({
      kind: 'campfire',
      x: 10,
      y: 4,
      width: 2,
      height: 2,
      rotation: 0,
      label: '',
    });
    expect(newLandmark('road', { width: 6, depth: 6 })).toMatchObject({ x: 0, width: 6 });
  });

  it('draws areas first, then water and roads, then what stands on them', () => {
    const kinds = (['trees', 'road', 'area', 'gate', 'water'] as const).map((kind) =>
      landmark(kind, kind),
    );

    expect(layered(kinds).map(({ id }) => id)).toEqual(['area', 'road', 'water', 'trees', 'gate']);
  });
});

it('saves whole units and trimmed names', () => {
  const draft = {
    ...land,
    landmarks: [landmark('river', 'water', { x: 1.4, label: ' Туул ' })],
    places: [house('r0', { y: 2.6 })],
  };

  expect(layoutOf(draft)).toEqual({
    ...land,
    landmarks: [landmark('river', 'water', { x: 1, label: 'Туул' })],
    places: [house('r0', { y: 3 })],
  });
});

it('brings everything back onto land made smaller', () => {
  const draft = {
    ...land,
    landmarks: [landmark('trees', 'trees', { x: 18 })],
    places: [house('r0', { y: 9 })],
  };

  expect(settled(draft)).toMatchObject({ landmarks: [{ x: 16 }], places: [{ y: 7 }] });
});

it('groups rooms by building, those of none last', () => {
  const [loose, north, south, alsoNorth] = [
    { id: '1', building: '' },
    { id: '2', building: 'North' },
    { id: '3', building: 'South' },
    { id: '4', building: 'North' },
  ];

  expect(byBuilding([loose, north, south, alsoNorth])).toEqual([
    { building: 'North', rooms: [north, alsoNorth] },
    { building: 'South', rooms: [south] },
    { building: '', rooms: [loose] },
  ]);
});
