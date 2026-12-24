import type { Fixture, FixtureKind } from '@/restaurant/types.ts';
import { onPlan } from './box.ts';
import type { Draft } from './draft.ts';

/** Width and depth a new fixture starts with, and its colour. */
const FIXTURE_SIZES = {
  wall: [10, 1, 'neutral'],
  door: [3, 3, 'neutral'],
  window: [6, 1, 'info'],
  bar: [12, 3, 'warning'],
  kitchen: [10, 6, 'destructive'],
  stage: [10, 5, 'primary'],
  sofa: [8, 3, 'neutral'],
  plant: [2, 2, 'success'],
  pillar: [2, 2, 'neutral'],
  restroom: [5, 5, 'info'],
  cashier: [4, 2, 'primary'],
  stairs: [4, 6, 'neutral'],
  zone: [14, 10, 'info'],
  text: [8, 2, 'neutral'],
} as const satisfies Record<FixtureKind, readonly [number, number, Fixture['tone']]>;

/** A new fixture in the plan's middle, at its kind's usual size and colour. */
export const newFixture = (kind: FixtureKind, draft: Draft): Fixture => {
  const [width, height, tone] = FIXTURE_SIZES[kind];

  return onPlan(
    {
      id: crypto.randomUUID().slice(0, 12),
      kind,
      x: (draft.width - width) / 2,
      y: (draft.depth - height) / 2,
      width,
      height,
      rotation: 0,
      label: '',
      tone,
    },
    draft,
  );
};
