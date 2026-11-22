import { IconChartBar } from '@tabler/icons-react';
import { Skeleton, Tabs } from 'erxes-ui';
import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import type { Summary } from '@/reports/types/summary.ts';
import { RoomFigures, WorkFigures } from './ReportFigures.tsx';
import { Breakdowns, DayTable } from './ReportTables.tsx';

const Occupancy = lazy(() =>
  import('./OccupancyStrip.tsx').then(({ OccupancyStrip }) => ({
    default: OccupancyStrip,
  })),
);

export const ReportContent = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RoomFigures summary={summary} />
      <Tabs.Content value="daily" className="flex min-h-80 flex-1 flex-col">
        <div className="mb-3 shrink-0">
          {summary.total.sold > 0 ? (
            <Suspense fallback={<Skeleton className="h-36" />}>
              <Occupancy days={summary.days} />
            </Suspense>
          ) : (
            <p className="flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm">
              <IconChartBar className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              {t('report-no-nights-sold', 'No room nights sold in this period.')}
            </p>
          )}
        </div>
        <DayTable summary={summary} />
      </Tabs.Content>
      <Tabs.Content value="breakdown">
        <Breakdowns summary={summary} />
      </Tabs.Content>
      <Tabs.Content value="operations">
        <WorkFigures summary={summary} />
      </Tabs.Content>
    </>
  );
};
