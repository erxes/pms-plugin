import { addDays } from '@pms/api/dates';
import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { DayRange } from '~/components/DateRows.tsx';
import { usePeriodSelection } from '~/lib/usePeriodSelection.ts';
import { FORECAST_DAYS } from '@/reports/states/reportParams.ts';
import { type ForecastNights, nightsAhead } from '@/reports/utils/forecastNights.ts';
import { PeriodPicker } from './PeriodPicker.tsx';

/** The nights the forecast looks at: so many from tomorrow, or any dates ahead picked on the calendar. */
export const ForecastPeriod = ({
  nights,
  today,
  onNights,
}: {
  nights: ForecastNights;
  today: string;
  onNights: (range: DayRange) => void;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const selection = usePeriodSelection(onNights);

  const next = (count: number) =>
    t('forecast-next-nights', { defaultValue: 'Next {{count}} nights', count });

  const day = (value: string) => format.date(`${value}T00:00:00`, 'MMM d, yyyy');

  return (
    <PeriodPicker
      name={t('Forecast period')}
      label={'days' in nights ? next(nights.days) : `${day(nights.from)} – ${day(nights.to)}`}
      range={'days' in nights ? nightsAhead(today, nights.days) : nights}
      presets={FORECAST_DAYS.map((count) => ({
        id: String(count),
        label: next(count),
        range: nightsAhead(today, count),
      }))}
      selection={selection}
      min={addDays(today, 1)}
    />
  );
};
