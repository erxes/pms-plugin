import { IconArrowUpRight, IconLayoutDashboard } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { type ActiveProperty, ErrorText, PageBody, ScopedPage } from '~/components/Page.tsx';
import { RefreshButton } from '~/components/RefreshButton.tsx';
import { useAccess } from '~/lib/access.tsx';
import { propertySearch, useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { Headline, Operations, TodayFigures } from '@/overview/components/OverviewFigures.tsx';
import { Performance } from '@/overview/components/Performance.tsx';
import { Readiness } from '@/overview/components/Readiness.tsx';
import { RoomStates } from '@/overview/components/RoomStates.tsx';
import { RoomTypeSales } from '@/overview/components/RoomTypeSales.tsx';
import { RoomsToSell } from '@/overview/components/RoomsToSell.tsx';
import { TableBookingsToday } from '@/overview/components/TableBookingsToday.tsx';
import { TodayBoard } from '@/overview/components/TodayBoard.tsx';

const Loading = () => (
  <>
    <Skeleton className="h-24" />
    <div className="grid gap-4 lg:grid-cols-2">
      <Skeleton className="h-40" />
      <Skeleton className="h-40" />
    </div>
    <Skeleton className="h-24" />
  </>
);

const Overview = ({ property }: { property: ActiveProperty }) => {
  const { can } = useAccess();

  const overview = useQuery(
    orpc.report.overview.queryOptions({ input: { propertyId: property.id } }),
  );

  const hasRooms = overview.data?.roomStates.some((state) => state.count > 0);

  return (
    <PageBody width="wide" className="@container">
      <ErrorText error={overview.error} />
      {overview.isPending && <Loading />}
      {overview.data &&
        (hasRooms ? (
          <>
            <Readiness propertyId={property.id} currency={property.currency} />
            <Headline overview={overview.data} />
            <RoomTypeSales
              roomTypes={overview.data.roomTypes}
              to={
                can('pms.report.view')
                  ? `/pms/reports?${new URLSearchParams({ property: property.id, section: 'sales', from: overview.data.today, to: overview.data.today })}`
                  : undefined
              }
            />
            {(can('pms.report.view') || can('pms.reservation.view')) && (
              <RoomsToSell
                propertyId={property.id}
                today={overview.data.today}
                to={
                  can('pms.report.view')
                    ? `/pms/reports?${new URLSearchParams({ property: property.id, section: 'forecast' })}`
                    : undefined
                }
              />
            )}
            <div className="grid gap-4 @3xl:grid-cols-2 @5xl:grid-cols-3">
              <div className="grid min-w-0 @3xl:col-span-2 @5xl:col-span-1">
                <RoomStates states={overview.data.roomStates} />
              </div>
              <TodayFigures overview={overview.data} propertyId={property.id} />
              <Operations overview={overview.data} propertyId={property.id} />
            </div>
            {can('pms.reservation.view') && <TodayBoard propertyId={property.id} />}
            {can('pms.table_booking.view') && (
              <TableBookingsToday propertyId={property.id} timezone={property.timezone} />
            )}
            {can('pms.report.view') && (
              <Performance propertyId={property.id} today={overview.data.today} />
            )}
          </>
        ) : (
          <Readiness propertyId={property.id} currency={property.currency} always />
        ))}
    </PageBody>
  );
};

export const OverviewPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const scope = useProperty();

  const frontDesk = can('pms.reservation.view') && (
    <Link
      to={`/pms/front-desk${propertySearch(scope.property?.id)}`}
      className={buttonVariants({ variant: 'outline', size: 'sm' })}
    >
      {t('Front desk')} <IconArrowUpRight />
    </Link>
  );

  return (
    <ScopedPage
      scope={scope}
      icon={IconLayoutDashboard}
      crumbs={[{ label: t('Overview') }]}
      actions={
        <>
          <RefreshButton
            queryKeys={[orpc.report.key(), orpc.stay.board.key(), orpc.tableBooking.key()]}
          />
          {frontDesk}
        </>
      }
    >
      {(property) => <Overview key={property.id} property={property} />}
    </ScopedPage>
  );
};
