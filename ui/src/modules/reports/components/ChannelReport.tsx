import { useQuery } from '@tanstack/react-query';
import { Skeleton, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { otaName } from '@/channels/utils/otaNames.ts';
import { DataList } from '@/reports/components/DataList.tsx';
import type { Column } from '@/reports/types/table.ts';

type Row = Outputs['report']['channels']['channels'][number];

const Count = ({ value }: { value: number }) => useFormat().number(value);

/** An OTA by its name; the desk, the website and the rest by how they booked. */
const ChannelName = ({ row }: { row: Row }) => {
  const valueName = useLabel();

  return row.ota ? otaName(row.ota, row.otaName ?? '') : valueName(row.channel);
};

const columnsOf = (currency: string): Column<Row>[] => {
  const money = (pick: (row: Row) => number) => (row: Row) => (
    <Money amount={pick(row)} currency={currency} />
  );

  const count = (pick: (row: Row) => number) => (row: Row) => <Count value={pick(row)} />;

  return [
    { header: 'Channel', size: 160, cell: (row) => <ChannelName row={row} /> },
    { header: 'Reservations', align: 'end', cell: count((row) => row.reservations) },
    { header: 'Nights', align: 'end', cell: count((row) => row.nights) },
    { header: 'Room revenue', align: 'end', size: 140, cell: money((row) => row.revenue) },
    { header: 'ADR', align: 'end', size: 124, cell: money((row) => row.adr) },
    { header: 'Commission', align: 'end', size: 124, cell: money((row) => row.commission) },
    { header: 'Net ADR', align: 'end', size: 124, cell: money((row) => row.netAdr) },
    { header: 'Cancelled', align: 'end', cell: count((row) => row.cancelled) },
    { header: 'No-show', align: 'end', cell: count((row) => row.noShows) },
  ];
};

/** Each sales channel and OTA over the period, by arrival, the best seller first. */
export const ChannelReport = ({
  input,
}: {
  input: { propertyId: string; from: string; to: string };
}) => {
  const { t } = useTranslation('pms');
  const report = useQuery(orpc.report.channels.queryOptions({ input }));

  if (!report.data) {
    return report.error ? (
      <ErrorText error={report.error} />
    ) : (
      <Skeleton className="h-24 shrink-0" />
    );
  }

  return (
    <DataList
      rows={report.data.channels}
      columns={columnsOf(report.data.currency)}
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
