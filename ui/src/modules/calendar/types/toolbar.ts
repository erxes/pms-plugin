import type { Outputs } from '~/lib/api.ts';

export type Filters = {
  days: number;
  onDays: (days: number) => void;
  types: Outputs['calendar']['grid']['roomTypes'];
  type: string;
  onType: (type: string) => void;
};
