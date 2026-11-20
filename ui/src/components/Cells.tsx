import { useTimezone } from '~/lib/property.tsx';
import { useFormat, useMoney } from 'erxes-ui';
import { TZDate } from '@date-fns/tz';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

export const RowLink = ({ to, children }: { to: string; children: string }) => (
  <Link className="font-medium hover:underline" to={to}>
    {children}
  </Link>
);

export const RowButton = ({ onClick, children }: { onClick: () => void; children: string }) => (
  <button type="button" className="font-medium hover:underline" onClick={onClick}>
    {children}
  </button>
);

export const YesNo = ({ value }: { value: boolean }) => {
  const { t } = useTranslation('pms');

  return value ? t('Yes') : t('No');
};

export const GuestName = ({ name }: { name: string | null }) => {
  const { t } = useTranslation('pms');

  return name ?? t('No guest yet');
};

export const Money = ({ amount, currency }: { amount: number; currency: string }) =>
  useMoney()(amount, currency);

export const DayText = ({ value }: { value: string | null }) => {
  const format = useFormat();

  return value ? format.date(`${value}T00:00:00`) : '';
};

/** A time at the hotel: in `timezone`, or the time zone of the property `propertyId` names. */
export const DateTimeText = ({
  value,
  timezone: given,
  propertyId,
}: {
  value: Date | string | null;
  timezone?: string;
  propertyId?: string;
}) => {
  const format = useFormat();
  const timezone = useTimezone(propertyId) ?? given;

  if (!value) return '';

  return format.dateTime(timezone ? new TZDate(new Date(value).getTime(), timezone) : value);
};

export const Stay = ({ checkIn, checkOut }: { checkIn: string; checkOut: string }) => {
  const format = useFormat();

  return `${format.date(`${checkIn}T00:00:00`, 'MMM d')} – ${format.date(`${checkOut}T00:00:00`, 'MMM d')}`;
};
