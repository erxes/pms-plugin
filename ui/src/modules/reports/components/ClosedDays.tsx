import { useQuery } from '@tanstack/react-query';
import { Skeleton, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { orpc } from '~/orpc.ts';
import { DataList } from '@/reports/components/DataList.tsx';
import { reportAmount } from '@/reports/utils/reportAmount.ts';
import type { Column } from '@/reports/types/table.ts';

type Row = Outputs['day']['list']['days'][number];

const Count = ({ value }: { value: number }) => useFormat().number(value);

const Day = ({ day }: { day: string }) => useFormat().date(`${day}T00:00:00`, 'EEE, MMM d');

const columnsOf = (currency: string): Column<Row>[] => {
  const money = (pick: (row: Row) => number) => (row: Row) => (
    <Money amount={pick(row)} currency={currency} />
  );

  const count = (pick: (row: Row) => number) => (row: Row) => <Count value={pick(row)} />;

  return [
    { header: 'Day', csv: (row) => row.day, size: 140, cell: (row) => <Day day={row.day} /> },
    { header: 'Sold', align: 'end', csv: (row) => row.sold, cell: count((row) => row.sold) },
    {
      header: 'Sellable rooms',
      align: 'end',
      size: 164,
      csv: (row) => row.rooms,
      cell: count((row) => row.rooms),
    },
    {
      header: 'Room revenue',
      align: 'end',
      size: 140,
      csv: (row) => reportAmount(row.roomRevenue, currency),
      cell: money((row) => row.roomRevenue),
    },
    {
      header: 'Charged',
      align: 'end',
      size: 140,
      csv: (row) => reportAmount(row.revenue, currency),
      cell: money((row) => row.revenue),
    },
    {
      header: 'Paid',
      align: 'end',
      size: 140,
      csv: (row) => reportAmount(row.paid, currency),
      cell: money((row) => row.paid),
    },
    {
      header: 'Arrivals',
      align: 'end',
      csv: (row) => row.arrivals,
      cell: count((row) => row.arrivals),
    },
    {
      header: 'Departures',
      align: 'end',
      csv: (row) => row.departures,
      cell: count((row) => row.departures),
    },
    {
      header: 'No-show',
      align: 'end',
      csv: (row) => row.noShows,
      cell: count((row) => row.noShows),
    },
  ];
};

/** The property's closed days over the period, the latest first, as they stood when each closed. */
export const ClosedDays = ({
  input,
}: {
  input: { propertyId: string; from: string; to: string };
}) => {
  const { t } = useTranslation('pms');
  const report = useQuery(orpc.day.list.queryOptions({ input }));

  if (!report.data) {
    return report.error ? (
      <ErrorText error={report.error} />
    ) : (
      <Skeleton className="h-24 shrink-0" />
    );
  }

  return (
    <DataList
      rows={report.data.days}
      columns={columnsOf(report.data.currency)}
      exportName={`closed-days-${input.from}-${input.to}`}
      currency={report.data.currency}
      empty={{
        icon: FIELD_ICONS.date,
        title: t('report-no-closed-days', 'No closed days in this period'),
        hint: t(
          'report-no-closed-days-hint',
          'Each day closes on its own at the hour set in Settings; its figures show here.',
        ),
      }}
      rowKey={(row) => row.day}
      fitHeight
    />
  );
};
