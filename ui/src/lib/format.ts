import { toIsoDay, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

const NO_MINOR = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'JPY',
  'KMF',
  'KRW',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);

const THREE_MINOR = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);

const unitOf = (currency: string) => {
  if (NO_MINOR.has(currency)) return 1;

  return THREE_MINOR.has(currency) ? 1000 : 100;
};

export const toMinor = (value: string, currency: string) =>
  Math.round(Number(value || 0) * unitOf(currency));

export const toMajor = (amount: number, currency: string) => amount / unitOf(currency);

export const useMoney = () => {
  const format = useFormat();

  return (amount: number, currency: string) => format.currency(toMajor(amount, currency), currency);
};

const WRITTEN: Record<string, string> = {
  api: 'API',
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
