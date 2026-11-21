import type { Hours } from '@/services/types/menu.ts';
import { timeOf } from '~/components/DateRows.tsx';
import { optionalNumber } from '~/lib/form.ts';

export const endsNextDay = ({ opensAt, closesAt }: Omit<Hours, 'durationMinutes'>) =>
  opensAt !== null && closesAt !== null && closesAt < opensAt;

export const hoursFrom = (form: FormData): Hours => ({
  opensAt: timeOf(form, 'opensAt'),
  closesAt: timeOf(form, 'closesAt'),
  durationMinutes: optionalNumber(form, 'durationMinutes'),
});
