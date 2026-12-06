const SECOND = 1_000;
const HOUR = 3_600_000;

/** A fetched answer that says how long until a hold in it stops keeping rooms. */
interface HoldAnswer {
  data: { nextChangeIn: number | null } | undefined;
  dataUpdatedAt: number;
  error: unknown;
}

/**
 * Milliseconds until the answer goes stale because a hold in it ran out, counted from when it
 * arrived, or false when nothing will. Between a second and an hour, so the wait stays sane.
 */
export const untilHoldChange = ({ data, dataUpdatedAt, error }: HoldAnswer, now: number) => {
  const nextChangeIn = data?.nextChangeIn ?? null;

  if (error || nextChangeIn === null) return false;

  return Math.min(HOUR, Math.max(SECOND, dataUpdatedAt + nextChangeIn - now));
};

/** A query's `refetchInterval` that refetches as a hold in its answer runs out. */
export const refetchAtHoldChange = ({ state }: { state: HoldAnswer }) =>
  untilHoldChange(state, Date.now());
