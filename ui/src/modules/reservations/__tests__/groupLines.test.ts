import { expect, test } from 'vite-plus/test';
import { pickedElsewhere, roomChoicesOf } from '@/rooms/utils/roomChoices.ts';
import {
  groupTotalsOf,
  linePicksOf,
  lineRoomsOf,
  typesLeftOf,
  typesTakenElsewhere,
} from '@/reservations/utils/groupLines.ts';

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

test('a room type stays on offer while the other lines leave it rooms, and comes back when one goes', () => {
  const items = [
    { roomType: { id: 'std' }, available: 8 },
    { roomType: { id: 'ste' }, available: 2 },
  ];

  const quotes = {
    a: { roomTypeId: 'std' },
    b: { roomTypeId: 'ste' },
    c: { roomTypeId: 'std' },
  };

  const lines = [
    { id: 'a', quantity: 6 },
    { id: 'b', quantity: 2 },
    { id: 'c', quantity: 1 },
  ];

  const taken = typesTakenElsewhere(lines, quotes, 'c');

  expect(taken).toEqual({ std: 6, ste: 2 });
  expect(typesLeftOf(items, taken).map(({ roomType, left }) => [roomType.id, left])).toEqual([
    ['std', 2],
  ]);
  // The line that took the suites keeps its own type.
  expect(
    typesLeftOf(items, typesTakenElsewhere(lines, quotes, 'b'), 'ste').map(({ left }) => left),
  ).toEqual([1, 2]);

  const removed = lines.filter((line) => line.id !== 'a');

  expect(typesLeftOf(items, typesTakenElsewhere(removed, quotes, 'c'))).toMatchObject([
    { roomType: { id: 'std' }, left: 8 },
  ]);
});

test('a room one line of the draft names leaves the other lines, and comes back when it changes', () => {
  const dates = { from: '2026-03-10', to: '2026-03-12' };
  const stay = { checkIn: dates.from, checkOut: dates.to };
  const rooms = ['201', '202', '203'].map((id) => ({ id, roomTypeId: 'std', state: 'inspected' }));
  const busy = rooms.map(({ id }) => ({ id, busy: [] }));

  const offered = (lines: Parameters<typeof linePicksOf>[0], id: string) =>
    roomChoicesOf({
      rooms,
      busy,
      stay,
      roomTypeId: 'std',
      picked: pickedElsewhere(linePicksOf(lines, dates), id),
    }).ids;

  const lines = [
    { id: 'row-1', quantity: 1, roomId: '202' },
    { id: 'row-2', quantity: 1, roomId: null },
    { id: 'row-3', quantity: 4, roomId: '201' },
  ];

  // A line for several rooms names none, so 201 stays on offer.
  expect(offered(lines, 'row-2')).toEqual(['201', '203']);
  expect(offered(lines, 'row-1')).toEqual(['201', '202', '203']);

  const moved = lines.map((line) => (line.id === 'row-1' ? { ...line, roomId: '203' } : line));

  expect(offered(moved, 'row-2')).toEqual(['201', '202']);
  expect(
    offered(
      lines.filter((line) => line.id !== 'row-1'),
      'row-2',
    ),
  ).toEqual(['201', '202', '203']);
});
