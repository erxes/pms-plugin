import { describe, expect, it } from 'vite-plus/test';
import type { CheckLine, CheckRecord } from '@/restaurant/types.ts';
import {
  isPending,
  pendingId,
  toggleNote,
  withAddedLine,
  withLinePatch,
  withoutChange,
  withoutLine,
} from './checkLines.ts';

const at = new Date(Date.UTC(2026, 11, 24, 8));

const line = (over: Partial<CheckLine> = {}): CheckLine => ({
  id: 'l1',
  createdAt: at,
  updatedAt: at,
  checkId: 'c1',
  itemId: 'tsuivan',
  productId: 'p1',
  name: 'Tsuivan',
  quantity: 1,
  baseUnitPrice: 18_000,
  unitPrice: 18_000,
  note: '',
  status: 'new',
  sentAt: null,
  sentBy: null,
  readyAt: null,
  servedAt: null,
  branchId: null,
  departmentId: null,
  ...over,
});

const check = (lines: CheckLine[]) =>
  ({ id: 'c1', lines }) satisfies Pick<CheckRecord, 'id' | 'lines'>;

const tea = { id: 'tea', name: 'Milk tea', price: 3_000, productId: 'p2' };
const tsuivan = { id: 'tsuivan', name: 'Tsuivan', price: 18_000, productId: 'p1' };

describe('toggleNote', () => {
  it('adds a quick note after what is written', () => {
    expect(toggleNote('', 'No onion')).toBe('No onion');
    expect(toggleNote('No onion', 'Spicy')).toBe('No onion, Spicy');
  });

  it('takes a quick note back out', () => {
    expect(toggleNote('No onion, Spicy', 'No onion')).toBe('Spicy');
  });
});

describe('withAddedLine', () => {
  it('counts another tap of the same dish on its line, as the API merges it', () => {
    const next = withAddedLine(check([line()]), tsuivan, 'pending:1', at);

    expect(next.lines).toHaveLength(1);
    expect(next.lines[0]?.quantity).toBe(2);
    expect(next.lines[0]?.id).toBe('l1');
  });

  it('starts a pending line for a dish not on the check yet', () => {
    const next = withAddedLine(check([line()]), tea, 'pending:1', at);

    expect(next.lines.map((one) => [one.id, one.name, one.quantity, one.unitPrice])).toEqual([
      ['l1', 'Tsuivan', 1, 18_000],
      ['pending:1', 'Milk tea', 1, 3_000],
    ]);
  });

  it('starts a new line when the same dish was sent, has a note or another price', () => {
    for (const other of [
      line({ status: 'sent' }),
      line({ note: 'No onion' }),
      line({ baseUnitPrice: 15_000, unitPrice: 15_000 }),
    ]) {
      expect(withAddedLine(check([other]), tsuivan, 'pending:1', at).lines).toHaveLength(2);
    }
  });

  it('counts a tap on a line a pricing rule discounted, by its menu price', () => {
    const next = withAddedLine(check([line({ unitPrice: 16_200 })]), tsuivan, 'pending:1', at);

    expect(next.lines.map((one) => [one.id, one.quantity])).toEqual([['l1', 2]]);
  });

  it('stops counting at 999, as the API caps a line', () => {
    const next = withAddedLine(check([line({ quantity: 999 })]), tsuivan, 'pending:1', at);

    expect(next.lines.map((one) => [one.id, one.quantity])).toEqual([['l1', 999]]);
  });

  it('counts five quick taps as five on one line', () => {
    let next = check([]);

    for (let tap = 0; tap < 5; tap += 1) next = withAddedLine(next, tsuivan, pendingId(), at);

    expect(next.lines.map((one) => one.quantity)).toEqual([5]);
  });
});

describe('withLinePatch and withoutLine', () => {
  it('changes only the line it names', () => {
    const next = withLinePatch(check([line(), line({ id: 'l2' })]), 'l2', { quantity: 3 });

    expect(next.lines.map((one) => one.quantity)).toEqual([1, 3]);
  });

  it('takes the line off', () => {
    expect(
      withoutLine(check([line(), line({ id: 'l2' })]), 'l1').lines.map((one) => one.id),
    ).toEqual(['l2']);
  });
});

describe('isPending', () => {
  it('knows a line the API has not stored yet', () => {
    expect(isPending(line({ id: pendingId() }))).toBe(true);
    expect(isPending(line())).toBe(false);
  });
});

const till = (lines: CheckLine[], over: Partial<Pick<CheckRecord, 'covers' | 'orderType'>> = {}) =>
  ({ ...check(lines), covers: 2, orderType: 'dine_in', ...over }) satisfies Pick<
    CheckRecord,
    'id' | 'lines' | 'covers' | 'orderType'
  >;

describe('withoutChange', () => {
  const soup = line();
  const milk = line({ id: 'l2', itemId: 'tea', name: 'Milk tea' });

  it('takes a refused dish off and keeps the ones tapped after it', () => {
    const before = till([soup]);
    const after = withAddedLine(before, tea, 'pending:1', at);
    const now = withAddedLine(after, { ...tsuivan, id: 'buuz' }, 'pending:2', at);

    expect(withoutChange(now, { before, after, tapped: true }).lines.map(({ id }) => id)).toEqual([
      'l1',
      'pending:2',
    ]);
  });

  it('takes off one of two taps of the same dish', () => {
    const before = till([]);
    const after = withAddedLine(before, tea, 'pending:1', at);
    const now = withAddedLine(after, tea, 'pending:2', at);

    expect(withoutChange(now, { before, after, tapped: true }).lines).toEqual([
      expect.objectContaining({ id: 'pending:1', quantity: 1 }),
    ]);
  });

  it('puts a refused quantity back, unless it was set again since', () => {
    const before = till([soup, milk]);
    const after = withLinePatch(before, 'l1', { quantity: 3 });
    const elsewhere = withLinePatch(after, 'l2', { note: 'no sugar' });
    const again = withLinePatch(after, 'l1', { quantity: 5 });

    expect(withoutChange(elsewhere, { before, after }).lines).toEqual([
      soup,
      { ...milk, note: 'no sugar' },
    ]);
    expect(withoutChange(again, { before, after }).lines[0]?.quantity).toBe(5);
  });

  it('returns a line that could not be removed to its place', () => {
    const before = till([soup, milk]);
    const after = withoutLine(before, 'l1');
    const now = withLinePatch(after, 'l2', { quantity: 4 });

    expect(withoutChange(now, { before, after }).lines).toEqual([soup, { ...milk, quantity: 4 }]);
  });

  it('puts the covers back and keeps an order type changed since', () => {
    const before = till([]);
    const after = { ...before, covers: 6 };
    const now = { ...after, orderType: 'takeaway' as const };

    expect(withoutChange(now, { before, after })).toEqual({ ...before, orderType: 'takeaway' });
  });
});
