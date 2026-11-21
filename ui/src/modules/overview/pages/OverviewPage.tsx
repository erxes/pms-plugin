import { IconArrowUpRight, IconBed, IconLayoutDashboard } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants, Empty, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { DayText } from '~/components/Cells.tsx';
import { type ActiveProperty, ErrorText, PageContent, ScopedPage } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { hotelDay } from '~/lib/format.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { Headline, Operations, TodayFigures } from '@/overview/components/OverviewFigures.tsx';
import { RoomStates } from '@/overview/components/RoomStates.tsx';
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
  { to: '/pms/room-types', name: 'Room types' },
  { to: '/pms/rooms', name: 'Rooms' },
  { to: '/pms/rates', name: 'Rates' },
] as const;

const GettingStarted = () => {
  const { t } = useTranslation('pms');

  return (
    <Empty className="min-h-72">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconBed />
        </Empty.Media>
        <Empty.Title>{t('overview-no-rooms', 'This property has no rooms yet')}</Empty.Title>
        <Empty.Description>
          {t(
            'overview-no-rooms-hint',
            'Add room types, then rooms and their rates to start taking reservations.',
          )}
        </Empty.Description>
      </Empty.Header>
      <Empty.Content className="flex-row flex-wrap justify-center">
        {SETUP.map(({ to, name }, index) => (
          <Link
            key={to}
            to={to}
            className={buttonVariants({ variant: index === 0 ? 'default' : 'outline' })}
          >
            {t(name)}
          </Link>
        ))}
      </Empty.Content>
    </Empty>
  );
};

const Overview = ({ property }: { property: ActiveProperty }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  const overview = useQuery(
    orpc.report.overview.queryOptions({ input: { propertyId: property.id } }),
  );

  const hasRooms = overview.data?.roomStates.some((state) => state.count > 0);

  return (
    <PageContent>
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-muted-foreground">
            <DayText value={hotelDay(property.timezone)} />
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{property.name}</h1>
        </div>
        {hasRooms && can('pms.reservation.view') && (
          <Link to="/pms/front-desk" className={buttonVariants({ variant: 'outline' })}>
            {t('Front desk')} <IconArrowUpRight />
          </Link>
        )}
      </header>
      <ErrorText error={overview.error} />
      {overview.isPending && <Loading />}
      {overview.data &&
        (hasRooms ? (
          <>
            <Headline overview={overview.data} />
            <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
              <div className="grid min-w-0 lg:col-span-2 xl:col-span-1">
                <RoomStates states={overview.data.roomStates} />
              </div>
              <TodayFigures overview={overview.data} />
              <Operations overview={overview.data} />
            </div>
            {can('pms.reservation.view') && <TodayBoard propertyId={property.id} />}
          </>
        ) : (
          <GettingStarted />
        ))}
    </PageContent>
  );
};

export const OverviewPage = () => {
  const { t } = useTranslation('pms');
  const scope = useProperty();

  return (
    <ScopedPage scope={scope} icon={IconLayoutDashboard} crumbs={[{ label: t('Overview') }]}>
      {(property) => <Overview key={property.id} property={property} />}
    </ScopedPage>
  );
};
