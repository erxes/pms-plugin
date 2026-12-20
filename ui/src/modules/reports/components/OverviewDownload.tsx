import { useTranslation } from 'react-i18next';
import { useLabel } from '~/lib/format.ts';
import type { Summary } from '@/reports/types/summary.ts';
import type { CsvCell } from '@/reports/utils/csv.ts';
import { reportAmount } from '@/reports/utils/reportAmount.ts';
import { ReportDownload } from './ReportDownload.tsx';

export const OverviewDownload = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const { total, currency, housekeeping, maintenance } = summary;
  const room = t('Rooms');
  const work = t('Housekeeping');
  const repairs = t('Maintenance');

  const rows = (): CsvCell[][] => [
    [t('Section'), t('Metric'), t('Value'), t('Currency')],
    [room, t('Rooms available'), total.available, null],
    [room, t('Sold'), total.sold, null],
    [room, t('Out of order'), total.outOfOrder, null],
    [room, t('Occupancy'), total.occupancy, null],
    [room, t('ADR'), reportAmount(total.adr, currency), currency],
    [room, t('RevPAR'), reportAmount(total.revPar, currency), currency],
    [room, t('Room revenue'), reportAmount(total.roomRevenue, currency), currency],
    ...summary.channels.flatMap((channel) => [
      [label(channel.channel), t('Arrivals'), channel.reservations, null],
      [label(channel.channel), t('Nights'), channel.nights, null],
      [
        label(channel.channel),
        t('report-channel-total', 'Booked for arrivals'),
        reportAmount(channel.amount, currency),
        currency,
      ],
    ]),
    ...summary.statuses.map(({ key, count }) => [t('Arrivals by status'), label(key), count, null]),
    ...summary.revenue.map(({ source, amount }) => [
      t('Revenue by source'),
      label(source),
      reportAmount(amount, currency),
      currency,
    ]),
    [work, t('Rooms cleaned'), housekeeping.done, null],
    [work, t('Average cleaning minutes'), housekeeping.averageMinutes, null],
    [work, t('Cleanings reopened'), housekeeping.reopened, null],
    [repairs, t('Repairs opened'), maintenance.opened, null],
    [repairs, t('Repairs completed'), maintenance.completed, null],
    [repairs, t('Repair cost'), reportAmount(maintenance.cost, currency), currency],
  ];

  return (
    <ReportDownload
      name="overview"
      period={{ from: summary.days[0]?.day ?? '', to: summary.days.at(-1)?.day ?? '' }}
      rows={rows}
    />
  );
};
