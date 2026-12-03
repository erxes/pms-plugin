import { useQuery } from '@tanstack/react-query';
import { Skeleton, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money, Percent } from '~/components/Cells.tsx';
import { Figure, FigureGrid, Group } from '~/components/Figures.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useLabel } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';

const TodayBreakdown = ({
  types,
  summary,
}: {
  types: Outputs['report']['sales']['roomTypes'] | undefined;
  summary: Outputs['report']['summary'] | undefined;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const name = useLabel();

  return (
    <div className="grid gap-4 @3xl:grid-cols-2">
      {types?.length ? (
        <Group title={t('Occupancy by room type')}>
          <dl className="divide-y px-4">
            {types.map((type) => (
              <div key={type.roomTypeId} className="flex items-center justify-between gap-3 py-2">
                <dt>{type.name}</dt>
                <dd className="text-sm tabular-nums">
                  <Percent value={type.occupancy} />
                </dd>
              </div>
            ))}
          </dl>
        </Group>
      ) : null}
      {summary && (
        <Group title={t('Today’s arrivals by channel')}>
          {summary.channels.length ? (
            <dl className="divide-y px-4">
              {summary.channels.map((channel) => (
                <div key={channel.channel} className="flex items-center justify-between gap-3 py-2">
                  <dt>{name(channel.channel)}</dt>
                  <dd className="text-sm tabular-nums">{format.number(channel.reservations)}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="p-4 text-sm text-muted-foreground">{t('No arrivals today')}</p>
          )}
        </Group>
      )}
    </div>
  );
};

/** Uses the report figures for the property's day and the following seven nights. */
export const Performance = ({ propertyId, today }: { propertyId: string; today: string }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const input = { propertyId, from: today, to: today };
  const summary = useQuery(orpc.report.summary.queryOptions({ input }));
  const sales = useQuery(orpc.report.sales.queryOptions({ input }));
  const forecast = useQuery(orpc.report.forecast.queryOptions({ input: { propertyId, days: 7 } }));

  const types = sales.data?.roomTypes.toSorted(
    (a, b) => b.sold - a.sold || a.name.localeCompare(b.name),
  );

  const ahead = forecast.data;

  const section = (id: string) =>
    `/pms/reports?${new URLSearchParams({ property: propertyId, section: id, from: today, to: today, days: '7' })}`;

  return (
    <>
      <ErrorText error={summary.error ?? sales.error ?? forecast.error} />
      {(summary.isPending || sales.isPending || forecast.isPending) && (
        <Skeleton className="h-24" />
      )}
      {summary.data && sales.data && (
        <Group title={t('Today’s performance')}>
          <FigureGrid className="grid-cols-2 @3xl:grid-cols-4">
            <Figure
              label={t('Posted revenue')}
              to={section('overview')}
              value={
                <Money
                  amount={summary.data.revenue.reduce((sum, row) => sum + row.amount, 0)}
                  currency={sales.data.currency}
                />
              }
            />
            <Figure
              label={t('Money taken')}
              to={section('sales')}
              value={
                <Money
                  amount={sales.data.payments.reduce((sum, row) => sum + row.amount, 0)}
                  currency={sales.data.currency}
                />
              }
            />
            <Figure
              label={t('Rooms cleaned')}
              value={format.number(summary.data.housekeeping.done)}
            />
            <Figure
              label={t('Best-selling room type')}
              to={section('sales')}
              value={types?.[0]?.sold ? types[0].name : '—'}
            />
          </FigureGrid>
        </Group>
      )}
      <TodayBreakdown types={types} summary={summary.data} />
      {ahead && (
        <Group
          title={t('forecast-next-nights', { defaultValue: 'Next {{count}} nights', count: 7 })}
        >
          <FigureGrid className="grid-cols-2 @3xl:grid-cols-3">
            <Figure
              label={t('Room nights sold')}
              to={section('forecast')}
              value={format.number(ahead.total.sold)}
            />
            <Figure label={t('Occupancy')} value={<Percent value={ahead.total.occupancy} />} />
            <Figure
              label={t('Room revenue')}
              value={<Money amount={ahead.total.roomRevenue} currency={ahead.currency} />}
            />
          </FigureGrid>
        </Group>
      )}
    </>
  );
};
