import { describe, expect, it } from 'vite-plus/test';
import { untilHoldChange } from '~/lib/holdChange.ts';

const MINUTE = 60_000;
const fetchedAt = Date.UTC(2026, 11, 7, 8);

const fetched = (nextChangeIn: number | null, error: Error | null = null) => ({
  data: { nextChangeIn },
  dataUpdatedAt: fetchedAt,
  error,
});

describe('refetching when a hold runs out', () => {
  it('waits until the hold the server named runs out, counted from when the answer came', () => {
    expect(untilHoldChange(fetched(20 * MINUTE), fetchedAt)).toBe(20 * MINUTE);
    expect(untilHoldChange(fetched(20 * MINUTE), fetchedAt + 5 * MINUTE)).toBe(15 * MINUTE);
  });

  it('does not wait when nothing is held, nothing came yet or the fetch failed', () => {
    expect(untilHoldChange(fetched(null), fetchedAt)).toBe(false);
    expect(untilHoldChange({ data: undefined, dataUpdatedAt: 0, error: null }, fetchedAt)).toBe(
      false,
    );
    expect(untilHoldChange(fetched(MINUTE, new Error('offline')), fetchedAt)).toBe(false);
  });

  it('waits at least a second and at most an hour', () => {
    expect(untilHoldChange(fetched(MINUTE), fetchedAt + 2 * MINUTE)).toBe(1_000);
    expect(untilHoldChange(fetched(3 * 24 * 60 * MINUTE), fetchedAt)).toBe(60 * MINUTE);
  });
});
