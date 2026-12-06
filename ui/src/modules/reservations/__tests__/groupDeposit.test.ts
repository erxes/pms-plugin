import { expect, test } from 'vite-plus/test';
import { depositSuggestion, groupDepositActions } from '@/reservations/utils/groupDeposit.ts';

const room = (id: string) => ({ id, adults: 2, children: 0 });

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
      { id: 'a', label: 'Standard · Flexible', total: 100_000, deposit: 50_000 },
      { id: 'b', label: 'Standard · Flexible', total: 100_000, deposit: 50_000 },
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

test('a group without a deposit offers only Require group deposit', () => {
  expect(groupDepositActions(null, open, all)).toEqual({
    require: true,
    edit: false,
    record: false,
    closed: false,
  });
  expect(groupDepositActions(null, null, { manage: false, pay: true }).require).toBe(false);
});

test('a required deposit is recorded on an open master folio and edited by a manager', () => {
  expect(groupDepositActions(200_000, open, all)).toEqual({
    require: false,
    edit: true,
    record: true,
    closed: false,
  });
  expect(groupDepositActions(200_000, open, { manage: false, pay: true })).toMatchObject({
    edit: false,
    record: true,
  });
});

test('a closed master folio takes no deposit and says so', () => {
  expect(groupDepositActions(200_000, { status: 'closed' }, all)).toMatchObject({
    record: false,
    closed: true,
  });
});

test('a member who cannot take payments, or cannot see the master folio, records nothing', () => {
  expect(groupDepositActions(200_000, open, { manage: true, pay: false })).toMatchObject({
    record: false,
    closed: false,
  });
  expect(groupDepositActions(200_000, null, all)).toMatchObject({ record: false, closed: false });
});
