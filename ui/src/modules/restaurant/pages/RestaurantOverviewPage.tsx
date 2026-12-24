import { IconCashRegister, IconChartPie } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { DayBar } from '~/components/DayBar.tsx';
import { type ActiveProperty, ErrorText, PageBody, ScopedPage } from '~/components/Page.tsx';
import { RefreshButton } from '~/components/RefreshButton.tsx';
import { useAccess } from '~/lib/access.tsx';
import { PROPERTY_QUERY, propertySearch, useHotelToday, useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import {
  ByMethod,
  ByOutlet,
  NoSales,
  OpenChecks,
  TopItems,
} from '@/restaurant/components/overview/OverviewGroups.tsx';
import {
  DayFigures,
  figureColumns,
  VoidsAndDiscounts,
} from '@/restaurant/components/overview/DayFigures.tsx';
import { SalesByHour } from '@/restaurant/components/overview/SalesByHour.tsx';
import { NoOutlets } from '@/restaurant/components/SetUp.tsx';
import { useDay } from '@/restaurant/hooks/useDay.ts';

/** Holds the page's shape while the day loads: four figures, then the chart beside payments. */
const Loading = ({ today }: { today: boolean }) => (
  <>
    <div className={figureColumns(today ? 4 : 3)}>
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
  const { can } = useAccess();

  const summary = useQuery(
    orpc.check.summary.queryOptions({ input: { propertyId: property.id, day } }),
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

  const checks = (isToday ? (open.data?.items ?? []) : []).toSorted(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  const { data } = summary;
  // A day with only voids still shows them: what came off the checks is worth a look.
  const quiet = !data.checks && !data.byMethod.length && !data.toRooms && !data.voided;

  const reportPath = can('pms.report.view')
    ? `/pms/reports?${new URLSearchParams({ [PROPERTY_QUERY]: property.id, section: 'restaurant', from: day, to: day })}`
    : undefined;

  // Nothing sells without a restaurant or bar: say so, not "no sales". A day that took
  // money or left checks open still shows them, even after its outlets closed.
  if (!outlets.data.length && quiet && !checks.length) return <NoOutlets />;

  if (quiet)
    return checks.length ? (
      <div className="grid items-start gap-4 @4xl:grid-cols-2">
        <OpenChecks propertyId={property.id} checks={checks} />
        <div className="min-w-0 @4xl:col-span-2">
          <NoSales day={day} today compact />
        </div>
      </div>
    ) : (
      <NoSales day={day} today={isToday} />
    );

  return (
    <>
      <DayFigures summary={data} today={isToday} />
      <div className="grid items-start gap-4 @4xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 @4xl:col-span-2">
          <SalesByHour summary={data} />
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
          <VoidsAndDiscounts summary={data} reportPath={reportPath} />
          {isToday && <OpenChecks propertyId={property.id} checks={checks} />}
        </div>
      </div>
    </>
  );
};

/** The restaurants' day at a glance: what sold, when, how it was paid, and what is open now. */
export const RestaurantOverviewPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const scope = useProperty();
  const today = useHotelToday(scope.property?.id);
  const { day, setDay } = useDay(today, { upToToday: true });

  return (
    <ScopedPage
      scope={scope}
      icon={IconChartPie}
      crumbs={[{ label: t('Restaurant overview') }]}
      actions={
        <>
          <RefreshButton queryKeys={[orpc.check.key(), orpc.outlet.key()]} />
          <DayBar day={day} today={today} setDay={setDay} last={today} />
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
        <PageBody width="wide" className="@container">
          <Overview key={property.id} property={property} day={day} today={today} />
        </PageBody>
      )}
    </ScopedPage>
  );
};
