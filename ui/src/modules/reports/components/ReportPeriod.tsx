import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { DayRange } from '~/components/DateRows.tsx';
import { daysThrough } from '@/reports/utils/reportRange.ts';
import type { usePeriodSelection } from '~/lib/usePeriodSelection.ts';
import { PRESETS } from '@/reports/constants/reportPeriods.ts';
import { PeriodPicker } from './PeriodPicker.tsx';

/** The period button and its picker. The page owns `selection`, so an empty report can open it. */
export const ReportPeriod = ({
  range,
  today,
  selection,
}: {
  range: DayRange;
  today: string;
  selection: ReturnType<typeof usePeriodSelection>;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  const presets = [
    { id: 'today', label: t('Today'), range: { from: today, to: today } },
    {
      id: 'month',
      label: t('Month to date'),
      range: { from: `${today.slice(0, 7)}-01`, to: today },
    },
    ...PRESETS.map((days) => ({
      id: String(days),
      label: t('last-days', { defaultValue: 'Last {{count}} days', count: days }),
      range: daysThrough(today, days),
    })),
  ];

  const start = format.date(`${range.from}T00:00:00`, 'MMM d');
  const end = format.date(`${range.to}T00:00:00`, 'MMM d');

  return (
    <PeriodPicker
      name={t('Period')}
      label={`${start} – ${end}`}
      range={range}
      presets={presets}
      selection={selection}
    />
  );
};
