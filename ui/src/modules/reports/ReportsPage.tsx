import { IconChartBar, IconChartPie, IconTable, IconTool } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, DatePicker, Skeleton, Tabs } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type DayRange, rangeOf, usePickerText } from '~/components/DateRows.tsx';
import { type ActiveProperty, ErrorText, ScopedPage } from '~/components/Page.tsx';
import { hotelDay } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { OccupancyStrip } from './OccupancyStrip.tsx';
import { RoomFigures, WorkFigures } from './ReportFigures.tsx';
import { Breakdowns, DayTable, type Summary } from './ReportTables.tsx';

const PRESETS = [7, 30, 90];

interface PeriodProps {
  range: DayRange;
  timezone: string | undefined;
  onChange: (range: DayRange) => void;
}

/** The period's own picker, then the usual periods that end today. */
const Toolbar = ({ range, timezone, onChange }: PeriodProps) => {
  const { t } = useTranslation('pms');
  const today = hotelDay(timezone);
  const pickerText = usePickerText();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap gap-1 rounded-md bg-muted p-1">
        {PRESETS.map((days) => {
          const from = hotelDay(timezone, 1 - days);
          const active = range.from === from && range.to === today;

          return (
            <Button
              key={days}
              size="sm"
              variant={active ? 'secondary' : 'ghost'}
              aria-pressed={active}
              onClick={() => onChange({ from, to: today })}
            >
              {t('last-days', { defaultValue: 'Last {{count}} days', count: days })}
            </Button>
          );
        })}
      </div>
      <fieldset className="max-w-full">
        <legend className="sr-only">{t('Period')}</legend>
        <DatePicker
          {...pickerText}
          mode="range"
          variant="outline"
          aria-label={t('Period')}
          clearable={false}
          value={{ from: range.from, to: range.to || null }}
          onChange={(picked) => onChange(rangeOf(picked))}
        />
      </fieldset>
    </div>
  );
};

const Loading = () => (
  <>
    <Skeleton className="h-24" />
    <Skeleton className="h-24" />
    <Skeleton className="h-40" />
  </>
);

const Body = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RoomFigures summary={summary} />
      <OccupancyStrip days={summary.days} />
      <Tabs defaultValue="daily">
        <div className="overflow-x-auto">
          <Tabs.List aria-label={t('Reports')}>
            <Tabs.Trigger value="daily">
              <IconTable />
              {t('By day')}
            </Tabs.Trigger>
            <Tabs.Trigger value="breakdown">
              <IconChartPie />
              {t('Report breakdown')}
            </Tabs.Trigger>
            <Tabs.Trigger value="operations">
              <IconTool />
              {t('Operations')}
            </Tabs.Trigger>
          </Tabs.List>
        </div>
        <div className="pt-4">
          <Tabs.Content value="daily">
            <DayTable summary={summary} />
          </Tabs.Content>
          <Tabs.Content value="breakdown">
            <Breakdowns summary={summary} />
          </Tabs.Content>
          <Tabs.Content value="operations">
            <WorkFigures summary={summary} />
          </Tabs.Content>
        </div>
      </Tabs>
    </>
  );
};

const Report = ({ property }: { property: ActiveProperty }) => {
  const { t } = useTranslation('pms');

  const [range, setRange] = useState<DayRange>(() => ({
    from: hotelDay(property.timezone, -29),
    to: hotelDay(property.timezone),
  }));

  const { from, to } = range;

  const summary = useQuery(
    orpc.report.summary.queryOptions({
      input: { propertyId: property.id, from, to },
      enabled: Boolean(from && to && from <= to),
    }),
  );

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
        <h1 className="text-xl font-semibold tracking-tight">{property.name}</h1>
        <Toolbar range={range} timezone={property.timezone} onChange={setRange} />
      </header>
      <ErrorText error={summary.error} />
      {!(from && to) && (
        <p className="text-sm text-muted-foreground">
          {t('report-pick-both', 'Pick the first and the last day to see the report.')}
        </p>
      )}
      {summary.isLoading && <Loading />}
      {summary.data && <Body summary={summary.data} />}
    </div>
  );
};

export const ReportsPage = () => {
  const { t } = useTranslation('pms');

  return (
    <ScopedPage icon={IconChartBar} crumbs={[{ label: t('Reports') }]}>
      {(property) => <Report key={property.id} property={property} />}
    </ScopedPage>
  );
};
