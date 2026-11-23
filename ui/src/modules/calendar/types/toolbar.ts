import type { Outputs } from '~/lib/api.ts';
import type { DayRange } from '~/components/DateRows.tsx';

export type Filters = {
  days: number;
  onDays: (days: number) => void;
  types: Outputs['calendar']['grid']['roomTypes'];
  type: string;
  onType: (type: string) => void;
};

export type CalendarDatesProps = {
  range: DayRange;
  onApply: (range: DayRange) => void;
};
