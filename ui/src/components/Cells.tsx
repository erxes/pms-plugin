import type { ReactNode } from 'react';
import { useTimezone } from '~/lib/property.tsx';
import { useFormat } from 'erxes-ui';
import { useMoneyText } from '~/lib/money.ts';
import { TZDate } from '@date-fns/tz';
import { useTranslation } from 'react-i18next';

/** A record's number that opens it; "RS-000069" never breaks across lines. */
export const RowButton = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" className="font-medium whitespace-nowrap hover:underline" onClick={onClick}>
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

/** A value that must stay on one line: an amount or a date never breaks in the middle. */
const OneLine = ({ children }: { children: string }) => (
  <span className="whitespace-nowrap">{children}</span>
);

/** A ratio with nothing to divide by, such as occupancy with no room to sell, never 0. */
export const NOT_AVAILABLE = '—';

const NotAvailable = () => {
  const { t } = useTranslation('pms');

  return <span title={t('Not available')}>{NOT_AVAILABLE}</span>;
};

/** An amount on one line, "8,260,000 ₮". A null amount is a ratio with nothing to divide by. */
export const Money = ({ amount, currency }: { amount: number | null; currency: string }) => {
  const money = useMoneyText();

  return amount === null ? <NotAvailable /> : <OneLine>{money(amount, currency)}</OneLine>;
};

/** A percentage such as occupancy; null when there was nothing to divide by. */
export const Percent = ({ value }: { value: number | null }) => {
  const format = useFormat();

  return value === null ? <NotAvailable /> : `${format.number(value)}%`;
};

export const DayText = ({ value }: { value: string | null }) => {
  const format = useFormat();

  return value ? <OneLine>{format.date(`${value}T00:00:00`)}</OneLine> : '';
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

  return (
    <OneLine>
      {format.dateTime(timezone ? new TZDate(new Date(value).getTime(), timezone) : value)}
    </OneLine>
  );
};

export const Stay = ({ checkIn, checkOut }: { checkIn: string; checkOut: string }) => {
  const format = useFormat();
  // "Nov 27 – 29": the month once when both days are in it.
  const sameMonth = checkIn.slice(0, 7) === checkOut.slice(0, 7);
  const from = format.date(`${checkIn}T00:00:00`, 'MMM d');
  const to = format.date(`${checkOut}T00:00:00`, sameMonth ? 'd' : 'MMM d');

  return (
    <span>
      <OneLine>{from}</OneLine> – <OneLine>{to}</OneLine>
    </span>
  );
};
