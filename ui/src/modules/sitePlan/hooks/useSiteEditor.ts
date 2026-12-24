import { rectangle } from '@pms/api/outline';
import { useState } from 'react';
import { planSize } from '@/restaurant/components/floor/editor/box.ts';
import { useView } from '@/restaurant/components/floor/editor/useView.ts';
import { boundsOf } from '@/restaurant/components/floor/geometry.ts';
import type {
  House,
  HouseKind,
  Landmark,
  LandmarkKind,
  SitePlan,
  SiteRoom,
} from '@/sitePlan/types.ts';
import {
  draftOf,
  layoutOf,
  newLandmark,
  settled,
  type SiteDraft,
  withRooms,
} from '@/sitePlan/utils/draft.ts';

export type SiteSelection =
  | { kind: 'house'; roomId: string }
  | { kind: 'landmark'; id: string }
  | null;

/**
 * The site plan being drawn: the draft, what is picked on it and every change to it. Nothing
 * saves until Save; Discard puts the saved plan back.
 */
export const useSiteEditor = (plan: SitePlan) => {
  const saved = draftOf(plan);
  // What stands past a narrower edge moves in when drawn, so typing "6" on the way to "60" moves nothing for good.
  const [typed, setTyped] = useState<SiteDraft>(saved);
  const [selection, select] = useState<SiteSelection>(null);
  const draft = settled(typed);
  const view = useView(boundsOf(rectangle(draft.width, draft.depth), 2));

  const update = (change: (current: SiteDraft) => SiteDraft) =>
    setTyped((current) => change(settled(current)));

  const addLandmark = (landmark: Landmark) => {
    update((current) => ({ ...current, landmarks: [...current.landmarks, landmark] }));
    select({ kind: 'landmark', id: landmark.id });
  };

  return {
    draft,
    view,
    selection,
    select,
    dirty: JSON.stringify(layoutOf(draft)) !== JSON.stringify(layoutOf(saved)),
    resize: (width: number, depth: number) =>
      setTyped((current) => ({ ...current, width: planSize(width), depth: planSize(depth) })),
    placeRooms: (rooms: SiteRoom[], kind: HouseKind) =>
      update((current) => withRooms(current, rooms, kind)),
    changeHouse: (house: House) =>
      update((current) => ({
        ...current,
        places: current.places.map((each) => (each.roomId === house.roomId ? house : each)),
      })),
    removeHouse: (roomId: string) => {
      update((current) => ({
        ...current,
        places: current.places.filter((each) => each.roomId !== roomId),
      }));
      select(null);
    },
    addLandmark: (kind: LandmarkKind) => addLandmark(newLandmark(kind, draft)),
    copyLandmark: (landmark: Landmark) =>
      addLandmark({
        ...landmark,
        id: crypto.randomUUID().slice(0, 12),
        x: landmark.x + 2,
        y: landmark.y + 2,
      }),
    changeLandmark: (landmark: Landmark) =>
      update((current) => ({
        ...current,
        landmarks: current.landmarks.map((each) => (each.id === landmark.id ? landmark : each)),
      })),
    removeLandmark: (id: string) => {
      update((current) => ({
        ...current,
        landmarks: current.landmarks.filter((each) => each.id !== id),
      }));
      select(null);
    },
    discard: () => {
      setTyped(saved);
      select(null);
    },
  };
};

export type SiteEditor = ReturnType<typeof useSiteEditor>;
