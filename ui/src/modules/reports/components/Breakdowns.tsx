import { useFormat } from 'erxes-ui';
import { useMoneyText } from '~/lib/money.ts';
import { useTranslation } from 'react-i18next';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';
import { statusColor } from '~/components/StatusBadge.tsx';
import type { Summary } from '@/reports/types/summary.ts';
import { Donut } from './Donut.tsx';

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** Where the period's reservations came from, how they stand and what the folios earned. */
export const Breakdowns = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const money = useMoneyText();
  const name = useLabel();
  const { channels, statuses, revenue, currency } = summary;
  const amount = (value: number) => money(value, currency);

  return (
    <div className="grid items-start gap-3 @3xl:grid-cols-2 @6xl:grid-cols-3">
      <Donut
        title={t('By channel')}
        empty={{
          icon: FIELD_ICONS.reservation,
          title: t('report-no-arrivals', 'No arrivals in this period'),
          hint: t(
            'report-no-channels-hint',
            'Confirmed reservations that arrive in these dates show here by channel.',
          ),
        }}
        formatValue={amount}
        totalLabel={t('report-channel-total', 'Booked for arrivals')}
        total={sum(channels.map((channel) => channel.amount))}
        slices={channels.map((channel) => ({
          key: channel.channel,
          label: name(channel.channel),
          value: channel.amount,
          detail: t('report-channel-detail', {
            defaultValue: '{{reservations}} reservations · {{nights}} nights',
            reservations: format.number(channel.reservations),
            nights: format.number(channel.nights),
          }),
        }))}
      />
      <Donut
        title={t('Reservations by status')}
        empty={{
          icon: FIELD_ICONS.status,
          title: t('report-no-reservations', 'No reservations in this period'),
          hint: t(
            'report-no-statuses-hint',
            'Reservations that arrive in these dates show here by status.',
          ),
        }}
        formatValue={(count) => format.number(count)}
        totalLabel={t('Reservations')}
        total={sum(statuses.map((status) => status.count))}
        slices={statuses.map((status) => ({
          key: status.key,
          label: name(status.key),
          value: status.count,
          color: statusColor(status.key),
        }))}
      />
      <Donut
        title={t('Revenue by source')}
        empty={{
          icon: FIELD_ICONS.folio,
          title: t('report-no-charges', 'No charges in this period'),
          hint: t(
            'report-no-charges-hint',
            'Folio charges dated in this period show here by source. Room nights post when the guest checks in.',
          ),
        }}
        formatValue={amount}
        totalLabel={t('report-posted-total', 'Posted to folios')}
        total={sum(revenue.map((row) => row.amount))}
        slices={revenue.map((row) => ({
          key: row.source,
          label: name(row.source),
          value: row.amount,
        }))}
      />
    </div>
  );
};
