import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { requestedStart } from '@/services/utils/serviceOrder.ts';
import {
  type DeadlineProblem,
  deadlineProblem,
  holdDeadlineAt,
  proposedDeadline,
} from '@/reservations/utils/holdDeadline.ts';
import { useSettings } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';

/**
 * A hold's deadline on the property's clock: proposed the property's hold time from when the hold
 * was started; while staff leave it as proposed, a save after it has passed proposes it again.
 * `kept` (`YYYY-MM-DDTHH:mm`) starts it at a deadline already chosen, such as a hold still ahead.
 */
export const useHoldDeadline = (
  propertyId: string,
  checkOut: string,
  kept: string | null = null,
) => {
  const [typed, setTyped] = useState<string | null>(kept);
  const [since, setSince] = useState(() => Date.now());
  const [problem, setProblem] = useState<DeadlineProblem | null>(null);
  const { data } = useQuery(orpc.property.list.queryOptions());
  const property = data?.items.find((candidate) => candidate.id === propertyId);
  const timezone = property?.timezone;
  const minutes = useSettings(propertyId).data?.holdMinutes;

  const proposed =
    timezone && minutes !== undefined ? proposedDeadline(since, minutes, timezone) : '';

  return {
    /** The property's clock is known, so a deadline can be read in it. */
    ready: timezone !== undefined && minutes !== undefined,
    proposed,
    /** The deadline as shown, in the property's clock (`YYYY-MM-DDTHH:mm`), or '' for none. */
    deadline: typed ?? proposed,
    setDeadline: (value: string) => {
      setTyped(value);
      setProblem(null);
    },
    /** Proposes the deadline again from now. */
    restart: () => {
      setSince(Date.now());
      setProblem(null);
    },
    clearProblem: () => setProblem(null),
    /** Why the last save could not use the deadline, until staff change it. */
    problem,
    /**
     * The deadline to save at `now`, a fresh proposal shown first if the untouched one has passed;
     * null, keeping the reason, when the API would refuse it.
     */
    heldUntilAt: (now: number) => {
      if (!timezone || minutes === undefined) return null;
      const local = holdDeadlineAt({ typed, shown: proposed, now, minutes, timezone });

      if (typed === null && local !== proposed) setSince(now);
      const at = requestedStart(local, timezone);

      const found = at ? deadlineProblem(local, { now, timezone, checkOut }) : 'outside';

      setProblem(found);

      return found ? null : at;
    },
  };
};
