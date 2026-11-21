import { Skeleton, Tabs } from 'erxes-ui';
import { lazy, Suspense } from 'react';
import type { Summary } from '@/reports/types/summary.ts';
import { RoomFigures, WorkFigures } from './ReportFigures.tsx';
import { Breakdowns, DayTable } from './ReportTables.tsx';

const Occupancy = lazy(() =>
  import('./OccupancyStrip.tsx').then(({ OccupancyStrip }) => ({
    default: OccupancyStrip,
  })),
);

export const ReportContent = ({ summary }: { summary: Summary }) => (
  <>
    <RoomFigures summary={summary} />
    <Tabs.Content value="daily">
      <div className="flex flex-col gap-4">
        <Suspense fallback={<Skeleton className="h-56" />}>
          <Occupancy days={summary.days} />
        </Suspense>
        <DayTable summary={summary} />
      </div>
    </Tabs.Content>
    <Tabs.Content value="breakdown">
      <Breakdowns summary={summary} />
    </Tabs.Content>
    <Tabs.Content value="operations">
      <WorkFigures summary={summary} />
    </Tabs.Content>
  </>
);
