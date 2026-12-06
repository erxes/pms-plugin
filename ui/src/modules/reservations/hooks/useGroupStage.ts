import { TZDate } from '@date-fns/tz';
import { useQuery } from '@tanstack/react-query';
import { useFormat } from 'erxes-ui';
import { useState } from 'react';
import { LOCAL_TIME } from '@/housekeeping/constants/tasks.ts';
import { orpc } from '~/orpc.ts';

export const GROUP_STAGES = ['inquiry', 'hold', 'confirm'] as const;

export type GroupStage = (typeof GROUP_STAGES)[number];

const MINUTE_MS = 60_000;

/**
 * How the group is booked, which staff choose: Confirm when they may confirm, else Hold. A hold
 * runs until a deadline that starts at the property's hold time from when the form opened.
 */
export const useGroupStage = (propertyId: string, mayConfirm: boolean) => {
  const format = useFormat();
  const [stage, setStage] = useState<GroupStage>(mayConfirm ? 'confirm' : 'hold');
  const [typed, setTyped] = useState<string | null>(null);
  const [opened] = useState(() => Date.now());
  const { data } = useQuery(orpc.property.list.queryOptions());
  const property = data?.items.find((candidate) => candidate.id === propertyId);
  const timezone = property?.timezone;
  const minutes = property?.policy.values.holdMinutes;

  const proposed =
    timezone && minutes !== undefined
      ? format.date(new TZDate(opened + minutes * MINUTE_MS, timezone), LOCAL_TIME)
      : '';

  return {
    stage,
    setStage,
    timezone,
    proposed,
    /** The deadline as typed, in the property's clock (`YYYY-MM-DDTHH:mm`), or '' for none. */
    deadline: typed ?? proposed,
    setDeadline: setTyped,
  };
};

export type GroupStageChoice = ReturnType<typeof useGroupStage>;
