import { addDays, todayIn } from '@pms/api/dates';
import { toIsoDay } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

const WRITTEN: Record<string, string> = {
  api: 'API',
  hvac: 'HVAC',
  ok: 'OK',
  ota: 'OTA',
  walk_in: 'Walk-in',
};

const label = (value: string) => {
  const written = WRITTEN[value];

  if (written) return written;

  const text = value.replaceAll('_', ' ');

  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
};

/** A stored value (`walk_in`, `checked_out`) in the member's language. */
export const useLabel = () => {
  const { t } = useTranslation('pms');

  return (value: string) => t(label(value));
};

export const useOptions = () => {
  const name = useLabel();

  return (values: readonly string[]) => values.map((value) => ({ value, label: name(value) }));
};

/** The date `days` from today at a hotel, in its time zone; the browser's until it is known. */
export const hotelDay = (timezone: string | undefined, days = 0) =>
  addDays(timezone ? todayIn(timezone) : toIsoDay(new Date()), days);
