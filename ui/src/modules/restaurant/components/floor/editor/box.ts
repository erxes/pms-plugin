import type { KeyboardEvent } from 'react';

/** A drawn thing's box: where it stands, its size and turn, in grid units and degrees. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

/** A plan's size in grid units. */
export interface PlanSize {
  width: number;
  depth: number;
}

/** The API's limit on a plan's sides and a box's place, in grid units. */
export const MAX_UNITS = 200;

export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

/** The plan's size as typed, a whole number of units the API takes. */
export const planSize = (value: number) => clamp(Math.round(value), 1, MAX_UNITS);

/** A box where it can stand: on the plan, turned 0–359°. It stays free, so a drag follows the pointer. */
export const onPlan = <T extends Box>(box: T, plan: PlanSize): T => {
  const width = clamp(box.width, 1, plan.width);
  const height = clamp(box.height, 1, plan.depth);

  return {
    ...box,
    width,
    height,
    x: clamp(box.x, 0, plan.width - width),
    y: clamp(box.y, 0, plan.depth - height),
    rotation: ((box.rotation % 360) + 360) % 360,
  };
};

/** A box as the API keeps it: whole units and degrees, still on the plan once rounded. */
export const whole = <T extends Box>(box: T, plan: PlanSize): T =>
  onPlan(
    {
      ...box,
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: Math.round(box.width),
      height: Math.round(box.height),
      rotation: Math.round(box.rotation),
    },
    plan,
  );

/** Arrow keys move the focused box or corner a unit, or five with Shift. */
const STEPS = new Map<string, [number, number]>([
  ['ArrowLeft', [-1, 0]],
  ['ArrowRight', [1, 0]],
  ['ArrowUp', [0, -1]],
  ['ArrowDown', [0, 1]],
]);

/** The part of a key press that decides what it does. */
type Press = Pick<KeyboardEvent, 'key' | 'shiftKey'>;

export const stepOf = (event: Press) => {
  const step = STEPS.get(event.key);
  const size = event.shiftKey ? 5 : 1;

  return step ? { x: step[0] * size, y: step[1] * size } : null;
};

export const removes = (event: Pick<Press, 'key'>) =>
  event.key === 'Delete' || event.key === 'Backspace';

/** What a key does to the focused box: move, turn (R, Shift+R back) or remove it. */
export const keyed = <T extends Box>(box: T, event: Press): T | 'remove' | null => {
  const step = stepOf(event);

  if (step) return { ...box, x: box.x + step.x, y: box.y + step.y };

  if (event.key === 'r' || event.key === 'R') {
    return { ...box, rotation: box.rotation + (event.key === 'R' ? -15 : 15) };
  }

  return removes(event) ? 'remove' : null;
};
