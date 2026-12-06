import { expect, test } from 'vite-plus/test';
import { depositSuggestion, groupDepositActions } from '@/reservations/utils/groupDeposit.ts';

const room = (id: string, quantity = 1) => ({ id, quantity });

const quote = (depositPercent: number) => ({
  roomType: 'Standard',
  ratePlan: 'Flexible',
  amount: 100_000,
  currency: 'MNT',
  depositPercent,
});

test("a group's deposit is each room's rate-plan deposit added up", () => {
  expect(depositSuggestion([room('a'), room('b')], { a: quote(50), b: quote(50) })).toEqual({
    total: 100_000,
    shares: [
      { id: 'a', label: 'Standard · Flexible', quantity: 1, total: 100_000, deposit: 50_000 },
      { id: 'b', label: 'Standard · Flexible', quantity: 1, total: 100_000, deposit: 50_000 },
    ],
  });
});

test("a line for several rooms asks each room's deposit once per room", () => {
  expect(depositSuggestion([room('a', 20)], { a: quote(50) })).toEqual({
    total: 1_000_000,
    shares: [
      {
        id: 'a',
        label: 'Standard · Flexible',
        quantity: 20,
        total: 2_000_000,
        deposit: 1_000_000,
      },
    ],
  });
});

test('a room not priced yet is left out of the deposit', () => {
  const { total, shares } = depositSuggestion([room('a'), room('b')], { a: quote(50) });

  expect(total).toBe(50_000);
  expect(shares.map((share) => share.id)).toEqual(['a']);
});

test('a plan without a deposit adds nothing, and a share rounds like a booking', () => {
  const { total, shares } = depositSuggestion([room('a'), room('b')], {
    a: quote(0),
    b: { ...quote(33), amount: 100_001 },
  });

  expect(shares.map((share) => share.deposit)).toEqual([0, 33_000]);
  expect(total).toBe(33_000);
});

const open = { status: 'open' };
const all = { manage: true, pay: true };
const booked = [{ status: 'confirmed' }, { status: 'cancelled' }];

const actions = (
  required: number | null,
  master: { status: string } | null,
  may = all,
  rooms = booked,
  requireBlocked: 'checked_in' | 'room_folio_paid' | null = null,
) => groupDepositActions({ required, master, rooms, requireBlocked }, may);

test('a group without a deposit offers only Require group deposit', () => {
  expect(actions(null, open)).toEqual({
    require: true,
    blocked: null,
    edit: false,
    remove: false,
    record: false,
    closed: false,
  });
  expect(actions(null, null, { manage: false, pay: true }).require).toBe(false);
});

test('a required deposit is recorded on an open master folio and edited by a manager', () => {
  expect(actions(200_000, open)).toEqual({
    require: false,
    blocked: null,
    edit: true,
    remove: true,
    record: true,
    closed: false,
  });
  expect(actions(200_000, open, { manage: false, pay: true })).toMatchObject({
    edit: false,
    remove: false,
    record: true,
  });
});

test('a closed master folio takes no deposit and says so', () => {
  expect(actions(200_000, { status: 'closed' })).toMatchObject({ record: false, closed: true });
});

test('a member who cannot take payments, or cannot see the master folio, records nothing', () => {
  expect(actions(200_000, open, { manage: true, pay: false })).toMatchObject({
    record: false,
    closed: false,
  });
  expect(actions(200_000, null)).toMatchObject({ record: false, closed: false });
});

test('a group with no room booked or staying offers no amount, only Remove', () => {
  const gone = [{ status: 'checked_out' }, { status: 'cancelled' }, { status: 'no_show' }];

  expect(actions(null, open, all, gone).require).toBe(false);
  expect(actions(200_000, open, all, gone)).toMatchObject({ edit: false, remove: true });
  expect(actions(200_000, open, all, [{ status: 'checked_in' }]).edit).toBe(true);
  expect(actions(null, null, all, [{ status: 'pending' }]).require).toBe(true);
});

test('Require group deposit gives way to the reason the master folio cannot be opened', () => {
  expect(actions(null, null, all, booked, 'checked_in')).toMatchObject({
    require: false,
    blocked: 'checked_in',
  });
  expect(actions(null, null, all, booked, 'room_folio_paid')).toMatchObject({
    require: false,
    blocked: 'room_folio_paid',
  });
  expect(actions(null, null, { manage: false, pay: true }, booked, 'checked_in').blocked).toBe(
    null,
  );
  expect(actions(null, null, all, [{ status: 'cancelled' }], 'room_folio_paid').blocked).toBe(null);
});
