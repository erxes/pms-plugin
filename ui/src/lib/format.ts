import { toIsoDay } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

const WRITTEN: Record<string, string> = {
  api: 'API',
  ccw: 'CCW',
  hvac: 'HVAC',
  ota: 'OTA',
  walk_in: 'Walk-in',
};

export const label = (value: string) => {
  const written = WRITTEN[value];

  if (written) return written;

  const text = value.replaceAll('_', ' ');

  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
};

export const useOptions = () => {
  const { t } = useTranslation('pms');

  return (values: readonly string[]) => values.map((value) => ({ value, label: t(label(value)) }));
};

export const addDays = (day: string, days: number) => {
  const date = new Date(`${day}T00:00:00Z`);

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
};

export const isoDay = (days = 0) => addDays(toIsoDay(new Date()), days);

export const daysOf = (from: string, to: string) => {
  const days: string[] = [];

  for (let day = from; day < to; day = addDays(day, 1)) days.push(day);

  return days;
};

export const nightsBetween = (checkIn: string, checkOut: string) =>
  Math.round(
    (new Date(`${checkOut}T00:00:00Z`).getTime() - new Date(`${checkIn}T00:00:00Z`).getTime()) /
      86_400_000,
  );
