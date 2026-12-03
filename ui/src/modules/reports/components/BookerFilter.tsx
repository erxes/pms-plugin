import { Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { BOOKERS } from '@/reports/states/reportParams.ts';

type Booker = (typeof BOOKERS)[number];

/** Counts everyone's bookings, only those made for a company, or only people booking for themselves. */
export const BookerFilter = ({
  booker,
  onBooker,
}: {
  booker: Booker;
  onBooker: (booker: Booker) => void;
}) => {
  const { t } = useTranslation('pms');

  const labels: Record<Booker, string> = {
    all: t('All bookings'),
    company: t('Company bookings'),
    individual: t('Individual bookings'),
  };

  return (
    <Select
      value={booker}
      onValueChange={(value) => {
        const next = BOOKERS.find((option) => option === value);

        if (next) {
          onBooker(next);
        }
      }}
    >
      <Select.Trigger aria-label={t('Booked by')} className="w-fit">
        <Select.Value>{labels[booker]}</Select.Value>
      </Select.Trigger>
      <Select.Content>
        {BOOKERS.map((option) => (
          <Select.Item key={option} value={option}>
            {labels[option]}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};
