import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DayText, Money } from '~/components/Cells.tsx';
import type { Column } from '@/reports/types/table.ts';
import { DataList } from '~/modules/reports/components/DataList.tsx';
import { Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Summary } from '@/reports/types/summary.ts';
import { useLabel } from '~/lib/format.ts';

type Day = Summary['days'][number];

type Channel = Summary['channels'][number];

type Revenue = Summary['revenue'][number];

type Counted = Summary['statuses'][number];

export const Count = ({ value }: { value: number }) => useFormat().number(value);

export const Percent = ({ value }: { value: number }) => `${useFormat().number(value)}%`;

const daysOf = (currency: string): Column<Day>[] => [
  { header: 'Day', size: 164, cell: (row) => <DayText value={row.day} /> },
  { header: 'Rooms', align: 'end', cell: (row) => <Count value={row.rooms} /> },
  { header: 'Out of order', align: 'end', cell: (row) => <Count value={row.outOfOrder} /> },
  { header: 'Sold', align: 'end', cell: (row) => <Count value={row.sold} /> },
  { header: 'Occupancy', align: 'end', cell: (row) => <Percent value={row.occupancy} /> },
  { header: 'ADR', align: 'end', cell: (row) => <Money amount={row.adr} currency={currency} /> },
  {
    header: 'RevPAR',
    align: 'end',
    cell: (row) => <Money amount={row.revPar} currency={currency} />,
  },
  {
    header: 'Room revenue',
    align: 'end',
    size: 132,
    cell: (row) => <Money amount={row.roomRevenue} currency={currency} />,
  },
];

type Name = (value: string) => string;

const channelsOf = (currency: string, valueName: Name): Column<Channel>[] => [
  { header: 'Channel', cell: (row) => valueName(row.channel) },
  { header: 'Reservations', align: 'end', cell: (row) => <Count value={row.reservations} /> },
  { header: 'Nights', align: 'end', cell: (row) => <Count value={row.nights} /> },
  {
    header: 'Amount',
    align: 'end',
    cell: (row) => <Money amount={row.amount} currency={currency} />,
  },
];

const revenueOf = (currency: string, valueName: Name): Column<Revenue>[] => [
  { header: 'Kind', cell: (row) => valueName(row.kind) },
  {
    header: 'Amount',
    align: 'end',
    cell: (row) => <Money amount={row.amount} currency={currency} />,
  },
];

const STATUSES: Column<Counted>[] = [
  { header: 'Status', cell: (row) => <StatusBadge status={row.key} /> },
  { header: 'Reservations', align: 'end', cell: (row) => <Count value={row.count} /> },
];

/** Each day's figures, in a box that scrolls so a long period keeps the page short. */
export const DayTable = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <h2 className="text-sm font-semibold">{t('report-daily-figures', 'Daily figures')}</h2>
      <DataList
        rows={summary.days.toReversed()}
        columns={daysOf(summary.currency)}
        empty={t('No days')}
        rowKey={(day) => day.day}
        fitHeight
      />
    </section>
  );
};

/** Where the period's reservations came from, how they stand and what the folios earned. */
export const Breakdowns = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const { currency } = summary;

  return (
    <div className="grid items-start gap-3 @4xl:grid-cols-2 @6xl:grid-cols-7 @6xl:*:col-span-2 @6xl:[&>section:first-child]:col-span-3">
      <Section title={t('By channel')}>
        <DataList
          rows={summary.channels}
          columns={channelsOf(currency, valueName)}
          rowKey={(channel) => channel.channel}
          empty={t('No reservations')}
        />
      </Section>
      <Section title={t('Reservations by status')}>
        <DataList
          rows={summary.statuses}
          columns={STATUSES}
          rowKey={(status) => status.key}
          empty={t('No reservations')}
        />
      </Section>
      <Section title={t('Folio revenue by kind')}>
        <DataList
          rows={summary.revenue}
          columns={revenueOf(currency, valueName)}
          rowKey={(revenue) => revenue.kind}
          empty={t('No revenue')}
        />
      </Section>
    </div>
  );
};
