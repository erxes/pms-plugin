import { useQuery } from '@tanstack/react-query';
import { Skeleton, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { otaName } from '@/channels/utils/otaNames.ts';
import { DataList, shareColumn } from '@/reports/components/DataList.tsx';
import { perNight, sumOf } from '@/reports/utils/totals.ts';
import { reportAmount } from '@/reports/utils/reportAmount.ts';
import type { Column } from '@/reports/types/table.ts';

/** A channel's figures; the total row's channel is `total`. */
type Row = Omit<Outputs['report']['channels']['channels'][number], 'channel'> & { channel: string };

/** The channels added up, for the row that leads the table. */
const totalOf = (rows: Row[]): Row => {
  const nights = sumOf(rows, (row) => row.nights);
  const revenue = sumOf(rows, (row) => row.revenue);
  const commission = sumOf(rows, (row) => row.commission);

  return {
    channel: 'total',
    ota: null,
    otaName: null,
    reservations: sumOf(rows, (row) => row.reservations),
    nights,
    revenue,
    commission,
    adr: perNight(revenue, nights),
    netAdr: perNight(revenue - commission, nights),
    cancelled: sumOf(rows, (row) => row.cancelled),
    noShows: sumOf(rows, (row) => row.noShows),
  };
};

const Count = ({ value }: { value: number }) => useFormat().number(value);

/** An OTA by its name; the desk, the website and the rest by how they booked. */
const ChannelName = ({ row }: { row: Row }) => {
  const valueName = useLabel();

  return row.ota ? otaName(row.ota, row.otaName ?? '') : valueName(row.channel);
};

const columnsOf = (
  currency: string,
  label: (value: string) => string,
  total: Row,
): Column<Row>[] => {
  const money = (pick: (row: Row) => number) => (row: Row) => (
    <Money amount={pick(row)} currency={currency} />
  );

  const count = (pick: (row: Row) => number) => (row: Row) => <Count value={pick(row)} />;

  const amount = (header: string, pick: (row: Row) => number, size = 124): Column<Row> => ({
    header,
    align: 'end',
    size,
    csv: (row) => reportAmount(pick(row), currency),
    cell: money(pick),
  });

  return [
    {
      header: 'Channel',
      csv: (row) => (row.ota ? otaName(row.ota, row.otaName ?? '') : label(row.channel)),
      size: 160,
      cell: (row) => <ChannelName row={row} />,
    },
    {
      header: 'Reservations',
      align: 'end',
      csv: (row) => row.reservations,
      cell: count((row) => row.reservations),
    },
    { header: 'Nights', align: 'end', csv: (row) => row.nights, cell: count((row) => row.nights) },
    amount('Room revenue', (row) => row.revenue, 140),
    shareColumn((row) => row.revenue, total.revenue),
    amount('ADR', (row) => row.adr),
    // Without an OTA's commission the net ADR is the ADR again, so both columns stay out.
    ...(total.commission > 0
      ? [amount('Commission', (row) => row.commission), amount('Net ADR', (row) => row.netAdr)]
      : []),
    {
      header: 'Cancelled',
      align: 'end',
      csv: (row) => row.cancelled,
      cell: count((row) => row.cancelled),
    },
    {
      header: 'No-show',
      align: 'end',
      csv: (row) => row.noShows,
      cell: count((row) => row.noShows),
    },
  ];
};

/** Each sales channel and OTA over the period, by arrival, the best seller first. */
export const ChannelReport = ({ input }: { input: Inputs['report']['channels'] }) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const report = useQuery(orpc.report.channels.queryOptions({ input }));

  if (!report.data) {
    return report.error ? (
      <ErrorText error={report.error} />
    ) : (
      <Skeleton className="h-24 shrink-0" />
    );
  }

  const total = totalOf(report.data.channels);

  return (
    <DataList
      rows={report.data.channels}
      total={total}
      columns={columnsOf(report.data.currency, label, total)}
      exportName={`channels-${input.booker ?? 'all'}`}
      exportPeriod={input}
      currency={report.data.currency}
      empty={{
        icon: FIELD_ICONS.reservation,
        title: t('report-no-arrivals', 'No arrivals in this period'),
        hint: t(
          'report-no-channels-hint',
          'Confirmed reservations that arrive in these dates show here by channel.',
        ),
      }}
      rowKey={(row) => `${row.channel}:${row.ota ?? ''}`}
      fitHeight
    />
  );
};
