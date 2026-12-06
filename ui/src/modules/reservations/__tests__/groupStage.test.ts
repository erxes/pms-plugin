import { expect, test } from 'vite-plus/test';
import { groupStageOf, liveRoomsOf } from '@/reservations/utils/groupStage.ts';

const NOW = new Date('2026-12-06T02:00:00Z');
const LATER = '2026-12-06T05:00:00.000Z';
const EARLIER = '2026-12-06T01:00:00.000Z';

const room = (status: string, heldUntil: string | null = null) => ({ status, heldUntil });

test('a group whose rooms are all pending without a deadline is an inquiry', () => {
  expect(groupStageOf([room('pending'), room('pending')], NOW)).toBe('inquiry');
});

test('a group whose pending rooms are held until a later time is held', () => {
  expect(groupStageOf([room('pending', LATER), room('pending', LATER)], NOW)).toBe('held');
});

test('a group whose hold deadline has passed has an expired hold', () => {
  expect(groupStageOf([room('pending', EARLIER), room('pending', EARLIER)], NOW)).toBe('expired');
});

test('a group whose rooms are confirmed or in house is confirmed', () => {
  expect(groupStageOf([room('confirmed'), room('checked_in')], NOW)).toBe('confirmed');
});

test('any other mix is mixed', () => {
  expect(groupStageOf([room('pending', LATER), room('confirmed')], NOW)).toBe('mixed');
  expect(groupStageOf([room('pending'), room('pending', LATER)], NOW)).toBe('mixed');
});

test('cancelled and no-show rooms do not count towards the stage', () => {
  expect(groupStageOf([room('confirmed'), room('cancelled')], NOW)).toBe('confirmed');
  expect(groupStageOf([room('checked_out'), room('no_show'), room('checked_in')], NOW)).toBe(
    'confirmed',
  );
  expect(groupStageOf([room('cancelled'), room('no_show')], NOW)).toBe('mixed');
});

test('a 20-room inquiry with one room cancelled is an inquiry for 19 rooms', () => {
  const rooms = [...Array.from({ length: 19 }, () => room('pending')), room('cancelled')];

  expect(groupStageOf(rooms, NOW)).toBe('inquiry');
  expect(liveRoomsOf(rooms)).toHaveLength(19);
});
