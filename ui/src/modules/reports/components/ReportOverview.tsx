import { IconCalendar, IconChartBar } from '@tabler/icons-react';
import { Button, Empty, Skeleton } from 'erxes-ui';
import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import type { Summary } from '@/reports/types/summary.ts';
import { RoomFigures, WorkFigures } from './ReportFigures.tsx';

const Trend = lazy(() =>
  import('./DailyTrend.tsx').then(({ DailyTrend }) => ({ default: DailyTrend })),
);

const Shares = lazy(() =>
  import('./Breakdowns.tsx').then(({ Breakdowns }) => ({ default: Breakdowns })),
);

const NothingSold = ({ onChangePeriod }: { onChangePeriod: () => void }) => {
  const { t } = useTranslation('pms');

  return (
    <Empty variant="outline">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconChartBar />
        </Empty.Media>
        <Empty.Title>
          {t('report-no-nights-sold', 'No room nights sold in this period.')}
        </Empty.Title>
        <Empty.Description>
          {t(
            'report-no-nights-hint',
            'Only confirmed, checked-in and checked-out reservations count. Try a longer period.',
          )}
        </Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <Button variant="outline" onClick={onChangePeriod}>
          <IconCalendar aria-hidden />
          {t('Change period')}
        </Button>
      </Empty.Content>
    </Empty>
  );
};

/**
 * The period at a glance: the headline figures, how they moved day by day, where the
 * reservations came from, and what housekeeping and maintenance did.
 */
export const ReportOverview = ({
  summary,
  onChangePeriod,
}: {
  summary: Summary;
  onChangePeriod: () => void;
}) => (
  <div className="flex flex-col gap-4">
    <RoomFigures summary={summary} />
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
