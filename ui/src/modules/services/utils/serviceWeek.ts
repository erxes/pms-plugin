import { WEEKDAYS } from '@/services/constants/week.ts';
import type { ServiceHours } from '@/services/types/menu.ts';

export const weekOf = ({ weeklyHours, opensAt, closesAt }: ServiceHours) =>
  weeklyHours ?? WEEKDAYS.map(() => ({ opensAt, closesAt }));
