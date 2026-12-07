import { IconArrowUpRight, IconBed, IconLayoutDashboard } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants, Empty, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { type ActiveProperty, ErrorText, ScopedPage } from '~/components/Page.tsx';
import { RefreshButton } from '~/components/RefreshButton.tsx';
import { useAccess } from '~/lib/access.tsx';
import { propertySearch, useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { Headline, Operations, TodayFigures } from '@/overview/components/OverviewFigures.tsx';
import { Performance } from '@/overview/components/Performance.tsx';
import { RoomStates } from '@/overview/components/RoomStates.tsx';
import { RoomTypeSales } from '@/overview/components/RoomTypeSales.tsx';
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

const SETUP = [
  { to: '/pms/settings/room-types', name: 'Room types', need: 'pms.property.manage' },
  { to: '/pms/settings/rooms', name: 'Rooms', need: 'pms.room.manage' },
  { to: '/pms/settings/rates', name: 'Rates', need: 'pms.rate.manage' },
] as const;

const GettingStarted = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const steps = SETUP.filter((step) => can(step.need));

  return (
    <Empty className="min-h-72">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconBed />
        </Empty.Media>
        <Empty.Title>{t('overview-no-rooms', 'This property has no rooms yet')}</Empty.Title>
        <Empty.Description>
          {steps.length
            ? t(
                'overview-no-rooms-hint',
                'Add room types, then rooms and their rates to start taking reservations.',
              )
            : t('setup-ask-manager', 'A manager sets this up in Settings.')}
        </Empty.Description>
      </Empty.Header>
      {steps.length > 0 && (
        <Empty.Content className="flex-row flex-wrap justify-center">
          {steps.map(({ to, name }, index) => (
            <Link
              key={to}
              to={`${to}${propertySearch(propertyId)}`}
              className={buttonVariants({ variant: index === 0 ? 'default' : 'outline' })}
            >
              {t(name)}
            </Link>
          ))}
        </Empty.Content>
      )}
    </Empty>
  );
};

const Overview = ({ property }: { property: ActiveProperty }) => {
  const { can } = useAccess();

  const overview = useQuery(
    orpc.report.overview.queryOptions({ input: { propertyId: property.id } }),
  );

  const hasRooms = overview.data?.roomStates.some((state) => state.count > 0);

  return (
    <div className="@container flex min-w-0 flex-col gap-4 p-4">
      <ErrorText error={overview.error} />
      {overview.isPending && <Loading />}
      {overview.data &&
        (hasRooms ? (
          <>
            <Headline overview={overview.data} propertyName={property.name} />
            <RoomTypeSales
              roomTypes={overview.data.roomTypes}
              to={
                can('pms.report.view')
                  ? `/pms/reports?${new URLSearchParams({ property: property.id, section: 'sales', from: overview.data.today, to: overview.data.today })}`
                  : undefined
              }
            />
            <div className="grid gap-4 @3xl:grid-cols-2 @5xl:grid-cols-3">
              <div className="grid min-w-0 @3xl:col-span-2 @5xl:col-span-1">
                <RoomStates states={overview.data.roomStates} />
              </div>
              <TodayFigures overview={overview.data} propertyId={property.id} />
              <Operations overview={overview.data} propertyId={property.id} />
            </div>
            {can('pms.reservation.view') && <TodayBoard propertyId={property.id} />}
            {can('pms.report.view') && (
              <Performance propertyId={property.id} today={overview.data.today} />
            )}
          </>
        ) : (
          <GettingStarted propertyId={property.id} />
        ))}
    </div>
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
          <RefreshButton queryKeys={[orpc.report.key(), orpc.stay.board.key()]} />
          {frontDesk}
        </>
      }
    >
      {(property) => <Overview key={property.id} property={property} />}
    </ScopedPage>
  );
};
