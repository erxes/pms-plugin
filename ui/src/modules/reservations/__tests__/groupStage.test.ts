import { expect, test } from 'vite-plus/test';
import { groupTotalsOf } from '@/reservations/utils/groupStage.ts';

test('twenty twin rooms are twenty rooms and forty guests', () => {
  expect(groupTotalsOf([{ quantity: 20, adults: 2, children: 0 }])).toEqual({
    rooms: 20,
    guests: 40,
  });
});

test("the group's size adds up every line's rooms and guests", () => {
  expect(
    groupTotalsOf([
      { quantity: 20, adults: 2, children: 0 },
      { quantity: 3, adults: 2, children: 1 },
    ]),
  ).toEqual({ rooms: 23, guests: 49 });
});

test('a group without lines has no rooms and no guests', () => {
  expect(groupTotalsOf([])).toEqual({ rooms: 0, guests: 0 });
});
