import { describe, expect, it } from 'vite-plus/test';
import { auditGroups } from '@/days/utils/auditGroups.ts';
import type { Audit } from '@/days/types.ts';

type Check = Audit['checks'][number];

const item = (id: string): Check['items'][number] => ({
  record: 'reservation',
  id,
  label: `R-${id}`,
  guest: 'Bat Bold',
  room: '101',
  since: null,
  checkIn: '2026-12-23',
  checkOut: '2026-12-24',
});

const check = (kind: Check['kind'], blocks: boolean, count: number): Check => ({
  kind,
  blocks,
  count,
  items: Array.from({ length: count }, (_, index) => item(`${kind}-${index}`)),
});

const checks = [
  check('open_shifts', true, 0),
  check('pending_payments', false, 2),
  check('pending_arrivals', true, 1),
  check('missing_postings', true, 0),
  check('open_checks', false, 0),
];

const exceptions: Audit['exceptions'] = [
  { kind: 'pending_payments', count: 2, amount: null },
  { kind: 'cash_count', count: null, amount: -500_00 },
];

describe('the day close as a checklist', () => {
  it('puts the blocking checks first, the warnings next and folds the clear ones at the end', () => {
    const { groups, clearCount, total } = auditGroups(checks, exceptions, []);

    expect(groups.map((group) => group.kind)).toEqual([
      'pending_arrivals',
      'pending_payments',
      'review',
      'clear',
    ]);
    expect(groups[0]).toMatchObject({ blocking: true, clear: false });
    expect(groups.at(-1)).toMatchObject({
      clear: true,
      kinds: ['open_shifts', 'missing_postings', 'open_checks'],
    });
    expect(clearCount).toBe(3);
    expect(total).toBe(5);
  });

  it('cannot close while a blocking check stands, whatever is ticked', () => {
    expect(auditGroups(checks, exceptions, ['pending_payments', 'cash_count'])).toMatchObject({
      canClose: false,
      reason: 'blocked',
    });
  });

  it('cannot close while an exception is not ticked, and closes once every kind is', () => {
    const cleared = checks.map((one) => (one.blocks ? { ...one, count: 0, items: [] } : one));

    expect(auditGroups(cleared, exceptions, ['cash_count'])).toMatchObject({
      canClose: false,
      reason: 'unacknowledged',
    });
    expect(auditGroups(cleared, exceptions, ['cash_count', 'pending_payments'])).toMatchObject({
      canClose: true,
      reason: null,
      clearCount: 4,
    });
  });

  it('marks each exception ticked or not, and the review clear once all are', () => {
    const { groups } = auditGroups([], exceptions, ['cash_count']);

    expect(groups).toEqual([
      {
        kind: 'review',
        blocking: false,
        clear: false,
        items: [
          { ...exceptions[0], ticked: false },
          { ...exceptions[1], ticked: true },
        ],
      },
    ]);
  });

  it('closes a day with nothing open and nothing to review', () => {
    expect(auditGroups([check('open_shifts', true, 0)], [], [])).toMatchObject({
      groups: [{ kind: 'clear' }],
      clearCount: 1,
      total: 1,
      canClose: true,
    });
  });
});
