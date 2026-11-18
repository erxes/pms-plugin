import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DayText, Money } from '~/components/Cells.tsx';
import { type Column, DataList } from '~/components/DataList.tsx';
import { Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useLabel } from '~/lib/format.ts';

export type Summary = Outputs['report']['summary'];

type Day = Summary['days'][number];

type Channel = Summary['channels'][number];

type Revenue = Summary['revenue'][number];

type Counted = Summary['statuses'][number];

export const Count = ({ value }: { value: number }) => useFormat().number(value);

export const Percent = ({ value }: { value: number }) => `${useFormat().number(value)}%`;

const daysOf = (currency: string): Column<Day>[] => [
  { header: 'Day', cell: (row) => <DayText value={row.day} /> },
  { header: 'Rooms', cell: (row) => <Count value={row.rooms} /> },
  { header: 'Out of order', cell: (row) => <Count value={row.outOfOrder} /> },
  { header: 'Sold', cell: (row) => <Count value={row.sold} /> },
  { header: 'Occupancy', cell: (row) => <Percent value={row.occupancy} /> },
  { header: 'ADR', cell: (row) => <Money amount={row.adr} currency={currency} /> },
  { header: 'RevPAR', cell: (row) => <Money amount={row.revPar} currency={currency} /> },
  { header: 'Room revenue', cell: (row) => <Money amount={row.roomRevenue} currency={currency} /> },
];

type Name = (value: string) => string;

const channelsOf = (currency: string, valueName: Name): Column<Channel>[] => [
  { header: 'Channel', cell: (row) => valueName(row.channel) },
  { header: 'Reservations', cell: (row) => <Count value={row.reservations} /> },
  { header: 'Nights', cell: (row) => <Count value={row.nights} /> },
  { header: 'Amount', cell: (row) => <Money amount={row.amount} currency={currency} /> },
];

const revenueOf = (currency: string, valueName: Name): Column<Revenue>[] => [
  { header: 'Kind', cell: (row) => valueName(row.kind) },
  { header: 'Amount', cell: (row) => <Money amount={row.amount} currency={currency} /> },
];

const STATUSES: Column<Counted>[] = [
  { header: 'Status', cell: (row) => <StatusBadge status={row.key} /> },
  { header: 'Reservations', cell: (row) => <Count value={row.count} /> },
];

export const ReportTables = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const { currency } = summary;

  return (
    <>
      <Section title={t('By day')}>
        <DataList rows={summary.days} columns={daysOf(currency)} empty={t('No days')} />
      </Section>
      <div className="grid gap-6 md:grid-cols-3">
        <Section title={t('By channel')}>
          <DataList
            rows={summary.channels}
            columns={channelsOf(currency, valueName)}
            empty={t('No reservations')}
          />
        </Section>
        <Section title={t('Reservations by status')}>
          <DataList rows={summary.statuses} columns={STATUSES} empty={t('No reservations')} />
        </Section>
        <Section title={t('Folio revenue by kind')}>
          <DataList
            rows={summary.revenue}
            columns={revenueOf(currency, valueName)}
            empty={t('No revenue')}
          />
        </Section>
      </div>
    </>
  );
};
