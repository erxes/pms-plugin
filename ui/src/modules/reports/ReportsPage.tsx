import { IconChartBar } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { DatePicker, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { type DayRange, rangeOf, usePickerText } from '~/components/DateRows.tsx';
import { type ActiveProperty, ErrorText, ScopedPage, Stat } from '~/components/Page.tsx';
import { hotelDay } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { Count, Percent, ReportTables, type Summary } from './ReportTables.tsx';

const Period = ({ range, onChange }: { range: DayRange; onChange: (range: DayRange) => void }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="w-72">
      <DatePicker
        {...usePickerText()}
        mode="range"
        variant="outline"
        aria-label={t('Period')}
        value={{ from: range.from, to: range.to || null }}
        onChange={(picked) => onChange(rangeOf(picked))}
      />
    </div>
  );
};

const Figures = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');
  const { total, currency } = summary;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Stat label={t('Occupancy')} value={<Percent value={total.occupancy} />} />
      <Stat label={t('ADR')} value={<Money amount={total.adr} currency={currency} />} />
      <Stat label={t('RevPAR')} value={<Money amount={total.revPar} currency={currency} />} />
      <Stat label={t('Room nights sold')} value={<Count value={total.sold} />} />
      <Stat
        label={t('Room revenue')}
        value={<Money amount={total.roomRevenue} currency={currency} />}
      />
    </div>
  );
};

const Work = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');
  const { housekeeping, maintenance, currency } = summary;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Stat label={t('Rooms cleaned')} value={<Count value={housekeeping.done} />} />
      <Stat
        label={t('Average cleaning minutes')}
        value={<Count value={housekeeping.averageMinutes} />}
      />
      <Stat label={t('Cleanings reopened')} value={<Count value={housekeeping.reopened} />} />
      <Stat label={t('Repairs opened')} value={<Count value={maintenance.opened} />} />
      <Stat label={t('Repairs completed')} value={<Count value={maintenance.completed} />} />
      <Stat
        label={t('Repair cost')}
        value={<Money amount={maintenance.cost} currency={currency} />}
      />
    </div>
  );
};

const Report = ({ property }: { property: ActiveProperty }) => {
  const { t } = useTranslation('pms');

  const [range, setRange] = useState<DayRange>(() => ({
    from: hotelDay(property.timezone, -30),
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
    <div className="flex flex-col gap-6 p-4">
      <Period range={range} onChange={setRange} />
      <ErrorText error={summary.error} />
      {!(from && to) && (
        <p className="text-sm text-muted-foreground">
          {t('report-pick-both', 'Pick the first and the last day to see the report.')}
        </p>
      )}
      {summary.isLoading && <Spinner area="lg" />}
      {summary.data && (
        <>
          <Figures summary={summary.data} />
          <Work summary={summary.data} />
          <ReportTables summary={summary.data} />
        </>
      )}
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
