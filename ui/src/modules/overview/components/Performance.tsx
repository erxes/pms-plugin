import { IconArrowRight, IconReportAnalytics } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants, Skeleton, useFormat } from 'erxes-ui';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Money, Percent } from '~/components/Cells.tsx';
import { Figure, FigureGrid } from '~/components/Figures.tsx';
import { Section, SectionLink } from '~/components/Section.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useLabel } from '~/lib/format.ts';
import { propertySearch } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';

const TodayBreakdown = ({
  types,
  summary,
  section,
}: {
  types: Outputs['report']['sales']['roomTypes'] | undefined;
  summary: Outputs['report']['summary'] | undefined;
  section: (id: string) => string;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const name = useLabel();

  return (
    <div className="grid gap-4 @3xl:grid-cols-2">
      {types?.length ? (
        <Section
          title={t('Occupancy by room type')}
          actions={
            <SectionLink
              to={section('sales')}
              label={t('overview-open-report', 'Open the {{report}} report', {
                report: t('Sales'),
              })}
            >
              {t('Details')}
            </SectionLink>
          }
        >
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
        </Section>
      ) : null}
      {summary && (
        <Section
          title={t('Today’s arrivals by channel')}
          actions={
            <SectionLink
              to={section('channels')}
              label={t('overview-open-report', 'Open the {{report}} report', {
                report: t('Channels'),
              })}
            >
              {t('Details')}
            </SectionLink>
          }
        >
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
        </Section>
      )}
    </div>
  );
};

const ReportsHeader = ({ to }: { to: string }) => {
  const { t } = useTranslation('pms');

  return (
    <header className="mt-2 flex items-center justify-between gap-2 border-t pt-4">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <IconReportAnalytics className="size-5 text-primary-text" aria-hidden />
        {t('Reports')}
      </h2>
      <Link to={to} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
        {t('All reports')} <IconArrowRight />
      </Link>
    </header>
  );
};

const NextNights = ({ ahead, to }: { ahead: Outputs['report']['forecast']; to: string }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  return (
    <Section
      title={t('forecast-next-nights', { defaultValue: 'Next {{count}} nights', count: 7 })}
      actions={
        <SectionLink
          to={to}
          label={t('overview-open-report', 'Open the {{report}} report', { report: t('Forecast') })}
        >
          {t('Details')}
        </SectionLink>
      }
    >
      <FigureGrid className="grid-cols-2 @3xl:grid-cols-3">
        <Figure label={t('Room nights sold')} to={to} value={format.number(ahead.total.sold)} />
        <Figure label={t('Occupancy')} to={to} value={<Percent value={ahead.total.occupancy} />} />
        <Figure
          label={t('Room revenue')}
          to={to}
          value={<Money amount={ahead.total.roomRevenue} currency={ahead.currency} />}
        />
      </FigureGrid>
    </Section>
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

  const section = (id: string) =>
    `/pms/reports?${new URLSearchParams({ property: propertyId, section: id, from: today, to: today, days: '7' })}`;

  return (
    <section className="flex flex-col gap-4">
      <ReportsHeader to={section('overview')} />
      <ErrorText error={summary.error ?? sales.error ?? forecast.error} />
      {(summary.isPending || sales.isPending || forecast.isPending) && (
        <Skeleton className="h-24" />
      )}
      {summary.data && sales.data && (
        <Section
          title={t('Today’s performance')}
          actions={
            <SectionLink
              to={section('overview')}
              label={t('overview-open-report', 'Open the {{report}} report', {
                report: t('Overview'),
              })}
            >
              {t('Details')}
            </SectionLink>
          }
        >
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
              to={`/pms/housekeeping${propertySearch(propertyId)}`}
              value={format.number(summary.data.housekeeping.done)}
            />
            <Figure
              label={t('Best-selling room type')}
              to={section('sales')}
              value={types?.[0]?.sold ? types[0].name : '—'}
            />
          </FigureGrid>
        </Section>
      )}
      <TodayBreakdown types={types} summary={summary.data} section={section} />
      {forecast.data && <NextNights ahead={forecast.data} to={section('forecast')} />}
    </section>
  );
};
