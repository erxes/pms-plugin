import { useState } from 'react';
import type { DayRange } from '~/components/DateRows.tsx';

export const usePeriodSelection = (onApply: (range: DayRange) => void) => {
  const [open, setOpen] = useState(false);
  const [startDay, setStartDay] = useState<string>();

  const changeOpen = (next: boolean) => {
    setOpen(next);

    if (!next) setStartDay(undefined);
  };

  const select = (next: DayRange) => {
    if (next.to) {
      onApply(next);
      changeOpen(false);
    } else {
      setStartDay(next.from || undefined);
    }
  };

  return { open, startDay, changeOpen, select };
};
