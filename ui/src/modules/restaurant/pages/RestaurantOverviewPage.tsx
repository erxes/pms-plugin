import { addDays } from '@pms/api/dates';
import {
  IconCash,
  IconCashRegister,
  IconChartPie,
  IconClock,
  IconReceipt2,
  IconUsers,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants, Skeleton } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Money } from '~/components/Cells.tsx';
import { Figure, Metric } from '~/components/Figures.tsx';
import { type ActiveProperty, ErrorText, ScopedPage } from '~/components/Page.tsx';
import { RefreshButton } from '~/components/RefreshButton.tsx';
import { useAccess } from '~/lib/access.tsx';
import { propertySearch, useHotelToday, useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { DayBar } from '@/restaurant/components/overview/DayBar.tsx';
import {
  ByMethod,
  ByOutlet,
  NoSales,
  OpenChecks,
  TopItems,
} from '@/restaurant/components/overview/OverviewGroups.tsx';
import { SalesByHour } from '@/restaurant/components/overview/SalesByHour.tsx';
import { NoOutlets } from '@/restaurant/components/SetUp.tsx';
import type { DaySummary } from '@/restaurant/types.ts';

const DAY_QUERY = 'day';

/** The change from the day before, as a percent: "+12% on the day before". */
const Change = ({ now, before }: { now: number; before: number | undefined }) => {
  const { t } = useTranslation('pms');

  if (before === undefined) return null;

  if (!before) return now ? t('None the day before') : null;

  const percent = Math.round(((now - before) / before) * 100);

  return (
    <span
      className={
        percent < 0
          ? 'text-destructive-text'
          : percent > 0
            ? 'text-success-text'
            : 'text-muted-foreground'
      }
    >
      {t('{{change}} on the day before', { change: `${percent > 0 ? '+' : ''}${percent}%` })}
    </span>
  );
};

/** A muted second line under a figure's hint. */
const Aside = ({ children }: { children: ReactNode }) => (
  <span className="text-xs text-muted-foreground">{children}</span>
);

/** Checks open right now, which belong to today only: a past day's checks all closed. */
const OpenNow = ({ summary }: { summary: DaySummary }) => {
  const { t } = useTranslation('pms');

  return (
    <Metric icon={IconClock}>
      <Figure
        label={t('Open now')}
        value={summary.openChecks}
        hint={
          <>
            {`${t('restaurant-open-total', 'Still to pay')} `}
            <Money amount={summary.openTotal} currency={summary.currency} />
          </>
        }
      />
    </Metric>
  );
};

/** Four figures across a wide page for today, three for a past day, which has nothing open. */
const FIGURES = 'grid gap-4 @lg:grid-cols-2 @4xl:grid-cols-4';
const PAST_FIGURES = 'grid gap-4 @lg:grid-cols-2 @4xl:grid-cols-3';

const Headline = ({
  summary,
  before,
  today,
}: {
  summary: DaySummary;
  before?: DaySummary;
  today: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { currency } = summary;
  const average = summary.checks ? Math.round(summary.sales / summary.checks) : 0;
  const perCover = summary.covers ? Math.round(summary.sales / summary.covers) : 0;

  return (
    <div className={today ? FIGURES : PAST_FIGURES}>
      <Metric icon={IconCash}>
        <Figure
          label={t('Sales before tax')}
          value={<Money amount={summary.sales} currency={currency} />}
          hint={<Change now={summary.sales} before={before?.sales} />}
        >
          {summary.discounts > 0 && (
            <Aside>
              {`${t('Discounts')} `}
              <Money amount={summary.discounts} currency={currency} />
            </Aside>
          )}
        </Figure>
      </Metric>
      <Metric icon={IconReceipt2}>
        <Figure
          label={t('Closed checks')}
          value={summary.checks}
          hint={<Change now={summary.checks} before={before?.checks} />}
        >
          <Aside>
            {`${t('Average check')} `}
            <Money amount={average} currency={currency} />
            {summary.voided > 0 && (
              <span className="whitespace-nowrap">
                {` · ${t('restaurant-voided-count', '{{count}} voided', { count: summary.voided })}`}
              </span>
            )}
          </Aside>
        </Figure>
      </Metric>
      <Metric icon={IconUsers}>
        <Figure
          label={t('Covers')}
          value={summary.covers}
          hint={<Change now={summary.covers} before={before?.covers} />}
        >
          <Aside>
            {`${t('Per guest')} `}
            <Money amount={perCover} currency={currency} />
          </Aside>
        </Figure>
      </Metric>
      {today && <OpenNow summary={summary} />}
    </div>
  );
};

/** Holds the page's shape while the day loads: four figures, then the chart beside payments. */
const Loading = ({ today }: { today: boolean }) => (
  <>
    <div className={today ? FIGURES : PAST_FIGURES}>
      {(today ? ['sales', 'checks', 'covers', 'open'] : ['sales', 'checks', 'covers']).map(
        (key) => (
          <Skeleton key={key} className="h-24" />
        ),
      )}
    </div>
    <div className="grid gap-4 @4xl:grid-cols-3">
      <Skeleton className="h-80 @4xl:col-span-2" />
      <Skeleton className="h-80" />
    </div>
  </>
);

const Overview = ({
  property,
  day,
  today,
}: {
  property: ActiveProperty;
  day: string;
  today: string;
}) => {
  const summary = useQuery(
    orpc.check.summary.queryOptions({ input: { propertyId: property.id, day } }),
  );

  const before = useQuery(
    orpc.check.summary.queryOptions({ input: { propertyId: property.id, day: addDays(day, -1) } }),
  );

  const isToday = day === today;

  const open = useQuery(
    orpc.check.list.queryOptions({
      input: { propertyId: property.id, statuses: ['open'], limit: 200 },
      enabled: isToday,
    }),
  );

  const outlets = useQuery(
    orpc.outlet.list.queryOptions({ input: { propertyId: property.id, active: true } }),
  );

  const error = summary.error ?? open.error ?? outlets.error;

  if (error) return <ErrorText error={error} />;

  if (!summary.data || !outlets.data || (isToday && open.isPending)) {
    return <Loading today={isToday} />;
  }

  // Nothing sells without a restaurant or bar: say so, not "no sales".
  if (!outlets.data.length && !summary.data.checks) return <NoOutlets />;

  const checks = (isToday ? (open.data?.items ?? []) : []).toSorted(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  const { data } = summary;
  const quiet = !data.checks && !data.byMethod.length && !data.toRooms;

  if (quiet)
    return checks.length ? (
      <div className="grid items-start gap-4 @4xl:grid-cols-3">
        <div className="min-w-0 @4xl:col-span-2">
          <NoSales day={day} today />
        </div>
        <OpenChecks checks={checks} />
      </div>
    ) : (
      <NoSales day={day} today={isToday} />
    );

  return (
    <>
      <Headline summary={data} before={before.data} today={isToday} />
      <div className="grid items-start gap-4 @4xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 @4xl:col-span-2">
          <SalesByHour summary={data} before={before.data} />
          {data.byOutlet.length > 1 ? (
            <div className="grid items-start gap-4 @2xl:grid-cols-2">
              <TopItems summary={data} />
              <ByOutlet summary={data} />
            </div>
          ) : (
            <TopItems summary={data} />
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <ByMethod summary={data} />
          {isToday && <OpenChecks checks={checks} />}
        </div>
      </div>
    </>
  );
};

/** The day shown, kept in the address: the property's today until stepped back, never after it. */
const useDay = (today: string) => {
  const [params, setParams] = useSearchParams();
  const asked = params.get(DAY_QUERY);
  const day = asked && asked < today ? asked : today;

  const setDay = (next: string) =>
    setParams(
      (now) => {
        if (next >= today) now.delete(DAY_QUERY);
        else now.set(DAY_QUERY, next);

        return now;
      },
      { replace: true },
    );

  return { day, setDay };
};

/** The restaurants' day at a glance: what sold, when, how it was paid, and what is open now. */
export const RestaurantOverviewPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const scope = useProperty();
  const today = useHotelToday(scope.property?.id);
  const { day, setDay } = useDay(today);

  return (
    <ScopedPage
      scope={scope}
      icon={IconChartPie}
      crumbs={[{ label: t('Restaurant overview') }]}
      actions={
        <>
          <RefreshButton queryKeys={[orpc.check.key()]} />
          <DayBar day={day} today={today} onChange={setDay} />
          {can('pms.check.work') && (
            <Link
              to={`/pms/pos${propertySearch(scope.property?.id)}`}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              <IconCashRegister />
              <span className="sr-only sm:not-sr-only">{t('Point of sale')}</span>
            </Link>
          )}
        </>
      }
    >
      {(property) => (
        <div className="@container flex min-w-0 flex-col gap-4 p-4">
          <Overview key={property.id} property={property} day={day} today={today} />
        </div>
      )}
    </ScopedPage>
  );
};
