import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { requestedStart } from '@/services/utils/serviceOrder.ts';
import {
  type DeadlineProblem,
  deadlineProblem,
  holdDeadlineAt,
  proposedDeadline,
} from '@/reservations/utils/holdDeadline.ts';
import { orpc } from '~/orpc.ts';

export const GROUP_STAGES = ['inquiry', 'hold', 'confirm'] as const;

export type GroupStage = (typeof GROUP_STAGES)[number];

/**
 * How the group is booked, which staff choose: Confirm when they may confirm, else Hold. A hold's
 * deadline is proposed the property's hold time from when Hold was picked (or the form opened);
 * while staff leave it as proposed, a save after it has passed proposes it again from then.
 */
export const useGroupStage = (propertyId: string, mayConfirm: boolean, checkOut: string) => {
  const [stage, setStage] = useState<GroupStage>(mayConfirm ? 'confirm' : 'hold');
  const [typed, setTyped] = useState<string | null>(null);
  const [since, setSince] = useState(() => Date.now());
  const [problem, setProblem] = useState<DeadlineProblem | null>(null);
  const { data } = useQuery(orpc.property.list.queryOptions());
  const property = data?.items.find((candidate) => candidate.id === propertyId);
  const timezone = property?.timezone;
  const minutes = property?.policy.values.holdMinutes;

  const proposed =
    timezone && minutes !== undefined ? proposedDeadline(since, minutes, timezone) : '';

  return {
    stage,
    choose: (next: GroupStage) => {
      if (next === 'hold' && stage !== 'hold') setSince(Date.now());
      setStage(next);
      setProblem(null);
    },
    /** The property's clock is known, so a deadline can be read in it. */
    ready: timezone !== undefined && minutes !== undefined,
    proposed,
    /** The deadline as shown, in the property's clock (`YYYY-MM-DDTHH:mm`), or '' for none. */
    deadline: typed ?? proposed,
    setDeadline: (value: string) => {
      setTyped(value);
      setProblem(null);
    },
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

export type GroupStageChoice = ReturnType<typeof useGroupStage>;
