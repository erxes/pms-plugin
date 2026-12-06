import { expect, test } from 'vite-plus/test';
import {
  deadlineProblem,
  holdDeadlineAt,
  proposedDeadline,
} from '@/reservations/utils/holdDeadline.ts';

const UB = 'Asia/Ulaanbaatar';

// 2026-12-06 10:00 in Ulaanbaatar (UTC+8).
const TEN = Date.parse('2026-12-06T02:00:00Z');
const MINUTE = 60_000;

test("a hold is proposed the property's hold time from now, on the property's clock", () => {
  expect(proposedDeadline(TEN, 30, UB)).toBe('2026-12-06T10:30');
});

test('a proposal never falls before its hold time, so a second past the minute rounds up', () => {
  expect(proposedDeadline(TEN + 1000, 30, UB)).toBe('2026-12-06T10:31');
});

test('an untouched proposal still ahead is sent as shown', () => {
  expect(
    holdDeadlineAt({
      typed: null,
      shown: '2026-12-06T10:30',
      now: TEN + 20 * MINUTE,
      minutes: 30,
      timezone: UB,
    }),
  ).toBe('2026-12-06T10:30');
});

test('an untouched proposal that has passed is proposed again from now', () => {
  expect(
    holdDeadlineAt({
      typed: null,
      shown: '2026-12-06T10:30',
      now: TEN + 35 * MINUTE,
      minutes: 30,
      timezone: UB,
    }),
  ).toBe('2026-12-06T11:05');
});

test('a deadline staff typed is sent as typed, even when it has passed', () => {
  expect(
    holdDeadlineAt({
      typed: '2026-12-06T10:10',
      shown: '2026-12-06T10:30',
      now: TEN + 35 * MINUTE,
      minutes: 30,
      timezone: UB,
    }),
  ).toBe('2026-12-06T10:10');
});

const days = { now: TEN, timezone: UB, checkOut: '2026-12-08' };

test('a deadline between now and the end of check-out day is fine', () => {
  expect(deadlineProblem('2026-12-06T10:30', days)).toBeNull();
  expect(deadlineProblem('2026-12-08T23:59', days)).toBeNull();
});

test('no deadline is missing', () => {
  expect(deadlineProblem('', days)).toBe('empty');
});

test('a deadline that has passed, or after check-out day, is outside the hold days', () => {
  expect(deadlineProblem('2026-12-06T10:00', days)).toBe('outside');
  expect(deadlineProblem('2026-12-09T00:00', days)).toBe('outside');
});
