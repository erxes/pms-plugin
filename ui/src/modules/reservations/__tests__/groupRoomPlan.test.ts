import { expect, test } from 'vite-plus/test';
import { groupRoomCounts, planGroupRooms } from '@/reservations/utils/groupRoomPlan.ts';

test('40 guests share 20 rooms and an odd guest gets the last room', () => {
  expect(groupRoomCounts(40, 2)).toEqual(Array.from({ length: 20 }, () => 2));
  expect(groupRoomCounts(41, 2)).toEqual([...Array.from({ length: 20 }, () => 2), 1]);
  expect(groupRoomCounts(102, 2)).toEqual([]);
  expect(groupRoomCounts(1, 2)).toEqual([]);
});

test('grouped rooms use available inventory and never reuse a sold-out room type', () => {
  const standard = { roomTypeId: 'standard', ratePlanId: 'base', available: 1, total: 100 };
  const deluxe = { roomTypeId: 'deluxe', ratePlanId: 'base', available: 2, total: 150 };

  const offers = new Map([
    [2, [standard, deluxe]],
    [1, [standard]],
  ]);

  expect(planGroupRooms([2, 2, 1], offers)).toEqual([
    { roomTypeId: 'deluxe', ratePlanId: 'base', adults: 2, quantity: 2 },
    { roomTypeId: 'standard', ratePlanId: 'base', adults: 1, quantity: 1 },
  ]);
  expect(planGroupRooms([2, 2, 2, 2], offers)).toBeNull();
});

test('forty guests two to a room plan one line of twenty twin rooms', () => {
  const twin = { roomTypeId: 'twin', ratePlanId: 'base', available: 20, total: 100 };

  expect(planGroupRooms(groupRoomCounts(40, 2), new Map([[2, [twin]]]))).toEqual([
    { roomTypeId: 'twin', ratePlanId: 'base', adults: 2, quantity: 20 },
  ]);
});

test('rooms spill to the next cheapest type as lines, the smaller room on its own line', () => {
  const twin = { roomTypeId: 'twin', ratePlanId: 'base', available: 3, total: 100 };
  const deluxe = { roomTypeId: 'deluxe', ratePlanId: 'flex', available: 5, total: 150 };

  expect(
    planGroupRooms(
      groupRoomCounts(9, 2),
      new Map([
        [2, [deluxe, twin]],
        [1, [twin]],
      ]),
    ),
  ).toEqual([
    { roomTypeId: 'twin', ratePlanId: 'base', adults: 2, quantity: 2 },
    { roomTypeId: 'deluxe', ratePlanId: 'flex', adults: 2, quantity: 2 },
    { roomTypeId: 'twin', ratePlanId: 'base', adults: 1, quantity: 1 },
  ]);
});
