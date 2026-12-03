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

  expect(planGroupRooms([2, 2, 1], offers)?.map(({ roomTypeId }) => roomTypeId)).toEqual([
    'deluxe',
    'deluxe',
    'standard',
  ]);
  expect(planGroupRooms([2, 2, 2, 2], offers)).toBeNull();
});
