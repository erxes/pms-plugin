import { expect, test } from 'vite-plus/test';
import { groupTotalsOf, lineRoomsOf } from '@/reservations/utils/groupLines.ts';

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

const twins = (available: number) => ({ roomTypeId: 'twin', available });

test('two lines of one room type share its free rooms', () => {
  const lines = [
    { id: 'a', quantity: 3 },
    { id: 'b', quantity: 1 },
  ];

  const quotes = { a: twins(3), b: twins(3) };

  expect(lineRoomsOf(lines, quotes, 'a')).toEqual({ max: 2, free: 2 });
  expect(lineRoomsOf(lines, quotes, 'b')).toEqual({ max: 0, free: 0 });
});

test("another room type's lines take none of a line's free rooms", () => {
  const lines = [
    { id: 'a', quantity: 3 },
    { id: 'b', quantity: 4 },
  ];

  expect(
    lineRoomsOf(lines, { a: twins(3), b: { roomTypeId: 'deluxe', available: 9 } }, 'a'),
  ).toEqual({ max: 3, free: 3 });
});

test("a line takes no more than the group's limit leaves after the other lines", () => {
  const lines = [
    { id: 'a', quantity: 1 },
    { id: 'b', quantity: 48 },
  ];

  expect(
    lineRoomsOf(lines, { a: twins(10), b: { roomTypeId: 'deluxe', available: 60 } }, 'a'),
  ).toEqual({ max: 2, free: 10 });
});

test('a line not priced yet is held only by the group limit', () => {
  expect(lineRoomsOf([{ id: 'a', quantity: 1 }], {}, 'a')).toEqual({ max: 50, free: undefined });
});
