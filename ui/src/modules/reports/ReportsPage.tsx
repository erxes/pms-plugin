import { IconChartBar, IconChartPie, IconRefresh, IconTable, IconTool } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, PageSubHeader, Skeleton, Tabs } from 'erxes-ui';
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { ErrorText, PageContent, ScopedPage } from '~/components/Page.tsx';
import { hotelDay } from '~/lib/format.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { RoomFigures, WorkFigures } from './ReportFigures.tsx';
import { ReportPeriod } from './ReportPeriod.tsx';
import { Breakdowns, DayTable, type Summary } from './ReportTables.tsx';

const Occupancy = lazy(() =>
  import('./OccupancyStrip.tsx').then(({ OccupancyStrip }) => ({ default: OccupancyStrip })),
);

const reportParams = {
  from: parseAsString,
  to: parseAsString,
  section: parseAsStringLiteral(['daily', 'breakdown', 'operations']).withDefault('daily'),
};

const periodSchema = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine(({ from, to }) => from <= to);

const ReportSections = () => {
  const { t } = useTranslation('pms');

  return (
    <PageSubHeader variant="flush" className="overflow-x-auto">
      <Tabs.List variant="flush" aria-label={t('Reports')}>
        <Tabs.Trigger value="daily">
          <IconTable className="size-4" aria-hidden />
          {t('By day')}
        </Tabs.Trigger>
        <Tabs.Trigger value="breakdown">
          <IconChartPie className="size-4" aria-hidden />
          {t('Report breakdown')}
        </Tabs.Trigger>
        <Tabs.Trigger value="operations">
          <IconTool className="size-4" aria-hidden />
          {t('Operations')}
        </Tabs.Trigger>
      </Tabs.List>
    </PageSubHeader>
  );
};

const ReportContent = ({ summary }: { summary: Summary }) => (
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

export const ReportsPage = () => {
  const { t } = useTranslation('pms');
  const scope = useProperty();
  const property = scope.property;
  const timezone = property?.timezone;
  const [params, setParams] = useQueryStates(reportParams);
  const period = periodSchema.safeParse(params).data;
  const range = period ?? { from: hotelDay(timezone, -29), to: hotelDay(timezone) };
  const { from, to } = range;

  const summary = useQuery(
    orpc.report.summary.queryOptions({
      input: { propertyId: property?.id ?? '', from, to },
      enabled: Boolean(property),
    }),
  );

  return (
    <Tabs
      className="h-full min-h-0 min-w-0"
      value={params.section}
      onValueChange={(section) => void setParams({ section })}
    >
      <ScopedPage
        scope={scope}
        icon={IconChartBar}
        crumbs={[{ label: t('Reports') }]}
        toolbar={<ReportSections />}
        actions={
          <>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('Refresh')}
              disabled={summary.isFetching}
              onClick={() => void summary.refetch()}
            >
              <IconRefresh />
            </Button>
            <ReportPeriod
              range={range}
              timezone={timezone}
              onApply={(next) => void setParams(next)}
            />
          </>
        }
      >
        {() => (
          <PageContent>
            <ErrorText error={summary.error} />
            {summary.isLoading && <Skeleton className="h-56" />}
            {summary.data && <ReportContent summary={summary.data} />}
          </PageContent>
        )}
      </ScopedPage>
    </Tabs>
  );
};
