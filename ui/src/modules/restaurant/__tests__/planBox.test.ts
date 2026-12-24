import { describe, expect, it } from 'vite-plus/test';
import {
  keyed,
  onPlan,
  planSize,
  removes,
  stepOf,
  whole,
} from '@/restaurant/components/floor/editor/box.ts';

const plan = { width: 20, depth: 10 };
const box = { x: 4, y: 3, width: 4, height: 2, rotation: 0 };
const press = (key: string, shiftKey = false) => ({ key, shiftKey });

describe('a box on a plan', () => {
  it('stays where it is, unrounded, while it is on the plan', () => {
    expect(onPlan({ ...box, x: 4.4 }, plan)).toEqual({ ...box, x: 4.4 });
  });

  it('is pushed back inside every edge', () => {
    expect(onPlan({ ...box, x: -3, y: -1 }, plan)).toMatchObject({ x: 0, y: 0 });
    expect(onPlan({ ...box, x: 19, y: 9 }, plan)).toMatchObject({ x: 16, y: 8 });
  });

  it('is at least a unit and at most the plan', () => {
    expect(onPlan({ ...box, width: 0, height: -2 }, plan)).toMatchObject({ width: 1, height: 1 });
    expect(onPlan({ ...box, width: 50, height: 50 }, plan)).toMatchObject({
      x: 0,
      y: 0,
      width: 20,
      height: 10,
    });
  });

  it('turns within 0 to 359 degrees', () => {
    expect(onPlan({ ...box, rotation: -15 }, plan).rotation).toBe(345);
    expect(onPlan({ ...box, rotation: 370 }, plan).rotation).toBe(10);
  });

  it('takes an emptied field as the least value', () => {
    expect(onPlan({ ...box, x: Number.NaN, width: Number.NaN }, plan)).toMatchObject({
      x: 0,
      width: 1,
    });
  });

  it('is saved in whole units, still on the plan once rounded', () => {
    expect(whole({ x: 15.6, y: 2.5, width: 4.4, height: 1.6, rotation: 44.7 }, plan)).toEqual({
      x: 16,
      y: 3,
      width: 4,
      height: 2,
      rotation: 45,
    });
    expect(whole({ ...box, x: 15.5, width: 4.5 }, plan)).toMatchObject({ x: 15, width: 5 });
    expect(whole({ ...box, rotation: 359.6 }, plan).rotation).toBe(0);
  });
});

it("rounds a plan's side and keeps it within 1 to 200", () => {
  expect([planSize(12.4), planSize(0), planSize(500)]).toEqual([12, 1, 200]);
});

describe('keys on a box', () => {
  it('moves it a unit with an arrow, five with Shift', () => {
    expect(stepOf(press('ArrowLeft'))).toMatchObject({ x: -1 });
    expect(keyed(box, press('ArrowLeft'))).toEqual({ ...box, x: 3 });
    expect(keyed(box, press('ArrowRight'))).toEqual({ ...box, x: 5 });
    expect(keyed(box, press('ArrowUp'))).toEqual({ ...box, y: 2 });
    expect(keyed(box, press('ArrowDown', true))).toEqual({ ...box, y: 8 });
  });

  it('turns it with R, and back with Shift+R', () => {
    expect(keyed(box, press('r'))).toEqual({ ...box, rotation: 15 });
    expect(keyed(box, press('R', true))).toEqual({ ...box, rotation: -15 });
  });

  it('removes it with Delete or Backspace, and leaves other keys alone', () => {
    expect(keyed(box, press('Delete'))).toBe('remove');
    expect(keyed(box, press('Backspace'))).toBe('remove');
    expect(keyed(box, press('a'))).toBeNull();
    expect(stepOf(press('a'))).toBeNull();
    expect(removes(press('a'))).toBe(false);
  });
});
