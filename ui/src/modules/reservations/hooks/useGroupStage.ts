import { useState } from 'react';
import { useHoldDeadline } from '@/reservations/hooks/useHoldDeadline.ts';

export const GROUP_STAGES = ['inquiry', 'hold', 'confirm'] as const;

export type GroupStage = (typeof GROUP_STAGES)[number];

/**
 * How the group is booked, which staff choose: Confirm when they may confirm, else Hold. A hold's
 * deadline is proposed the property's hold time from when Hold was picked (or the form opened).
 */
export const useGroupStage = (propertyId: string, mayConfirm: boolean, checkOut: string) => {
  const [stage, setStage] = useState<GroupStage>(mayConfirm ? 'confirm' : 'hold');
  const hold = useHoldDeadline(propertyId, checkOut);

  return {
    ...hold,
    stage,
    choose: (next: GroupStage) => {
      if (next === 'hold' && stage !== 'hold') hold.restart();
      else hold.clearProblem();
      setStage(next);
    },
  };
};

export type GroupStageChoice = ReturnType<typeof useGroupStage>;
