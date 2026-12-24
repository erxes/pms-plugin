import { IconCalendar, IconChartBar } from '@tabler/icons-react';
import { Button, Skeleton } from 'erxes-ui';
import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { Section } from '~/components/Section.tsx';
import type { Summary } from '@/reports/types/summary.ts';
import { RoomFigures, WorkFigures } from './ReportFigures.tsx';
import { OverviewDownload } from './OverviewDownload.tsx';

const Trend = lazy(() =>
  import('./DailyTrend.tsx').then(({ DailyTrend }) => ({ default: DailyTrend })),
);

const Shares = lazy(() =>
  import('./Breakdowns.tsx').then(({ Breakdowns }) => ({ default: Breakdowns })),
);

const NothingSold = ({ onChangePeriod }: { onChangePeriod: () => void }) => {
  const { t } = useTranslation('pms');

  return (
    <Section title={t('Occupancy by day')}>
      <Blank
        icon={IconChartBar}
        title={t('report-no-nights-sold', 'No room nights sold in this period')}
        hint={t(
          'report-no-nights-hint',
          'Only confirmed, checked-in and checked-out reservations count. Try a longer period.',
        )}
        action={
          <Button variant="outline" onClick={onChangePeriod}>
            <IconCalendar aria-hidden />
            {t('Change period')}
          </Button>
        }
      />
    </Section>
  );
};

/**
 * The period at a glance: the headline figures and their change from the period before, how
 * they moved day by day, where the reservations came from, and what housekeeping and
 * maintenance did.
 */
export const ReportOverview = ({
  summary,
  previous,
  onChangePeriod,
}: {
  summary: Summary;
  previous?: Summary['total'];
  onChangePeriod: () => void;
}) => (
  <div className="flex flex-col gap-4">
    <div className="flex justify-end">
      <OverviewDownload summary={summary} />
    </div>
    <RoomFigures summary={summary} previous={previous} />
    {summary.total.sold > 0 ? (
      <Suspense fallback={<Skeleton className="h-72" />}>
        <Trend days={summary.days} currency={summary.currency} />
      </Suspense>
    ) : (
      <NothingSold onChangePeriod={onChangePeriod} />
    )}
    <Suspense fallback={<Skeleton className="h-64" />}>
      <Shares summary={summary} />
    </Suspense>
    <WorkFigures summary={summary} />
  </div>
);
