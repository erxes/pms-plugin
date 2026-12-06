import { partsIn } from '@pms/api/dates';
import { requestedStart } from '@/services/utils/serviceOrder.ts';

const MINUTE_MS = 60_000;

/**
 * A hold's deadline `minutes` from `now`, on the property's clock (`yyyy-MM-ddTHH:mm`), rounded up
 * to the minute so it is never shorter than the hold time.
 */
export const proposedDeadline = (now: number, minutes: number, timezone: string) => {
  const { day, time } = partsIn(
    timezone,
    new Date(Math.ceil((now + minutes * MINUTE_MS) / MINUTE_MS) * MINUTE_MS),
  );

  return `${day}T${time}`;
};

const isAhead = (local: string, now: number, timezone: string) =>
  (requestedStart(local, timezone)?.getTime() ?? 0) > now;

/**
 * The deadline a hold is saved with: the one staff typed, else the shown proposal while it is still
 * ahead, else a new proposal from `now`, so a form filled slowly still holds.
 */
export const holdDeadlineAt = ({
  typed,
  shown,
  now,
  minutes,
  timezone,
}: {
  typed: string | null;
  shown: string;
  now: number;
  minutes: number;
  timezone: string;
}) => {
  if (typed !== null) return typed;

  return isAhead(shown, now, timezone) ? shown : proposedDeadline(now, minutes, timezone);
};

/**
 * Why the API would refuse a hold deadline: none given (`empty`), or not between now and the end
 * of check-out day in the property's time (`outside`).
 */
export type DeadlineProblem = 'empty' | 'outside';

export const deadlineProblem = (
  local: string,
  { now, timezone, checkOut }: { now: number; timezone: string; checkOut: string },
): DeadlineProblem | null => {
  if (!local) return 'empty';

  return isAhead(local, now, timezone) && local.slice(0, 10) <= checkOut ? null : 'outside';
};
