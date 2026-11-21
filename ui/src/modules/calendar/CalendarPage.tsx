import { IconBed, IconCalendar, IconCategory } from '@tabler/icons-react';
import { addDays, nightsOf } from '@pms/api/dates';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants, Empty, Skeleton, useOpenRecord } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { reservationAdd } from '@/reservations/ReservationAdd.tsx';
import { type ActiveProperty, ErrorText, ScopedPage } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { hotelDay } from '~/lib/format.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { CalendarGrid, type GridRoom } from './CalendarGrid.tsx';
import { CalendarLegend, CalendarToolbar } from './CalendarToolbar.tsx';

const NoInventory = ({ hasTypes }: { hasTypes: boolean }) => {
  const { t } = useTranslation('pms');
  const Icon = hasTypes ? IconBed : IconCategory;

  return (
    <div className="flex min-h-64 flex-1 rounded-lg border border-dashed bg-muted/25">
      <Empty className="flex-1">
        <Empty.Header>
          <Empty.Media>
            <span className="flex size-14 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Icon className="size-7" />
            </span>
          </Empty.Media>
          <Empty.Title>
            <span className="text-lg">{hasTypes ? t('No rooms yet') : t('No room types yet')}</span>
          </Empty.Title>
          <Empty.Description>
            {hasTypes
              ? t(
                  'calendar-add-rooms',
                  'Add rooms to see them on the calendar and book their free nights.',
                )
              : t(
                  'calendar-no-room-types',
                  'The calendar lists the rooms of each room type. Add a room type, then its rooms.',
                )}
          </Empty.Description>
        </Empty.Header>
        <Empty.Content>
          <Link
            to={hasTypes ? '/pms/rooms' : '/pms/room-types'}
            className={buttonVariants({ variant: 'default' })}
          >
            {hasTypes ? t('Rooms') : t('Room types')}
          </Link>
        </Empty.Content>
      </Empty>
    </div>
  );
};

const PropertyCalendar = ({ property }: { property: ActiveProperty }) => {
  const { can } = useAccess();
  const { openNew } = useOpenRecord();
  const today = hotelDay(property.timezone);
  const [from, setFrom] = useState(today);
  const [days, setDays] = useState(14);
  const [type, setType] = useState('all');
  const to = addDays(from, days);

  const grid = useQuery(
    orpc.calendar.grid.queryOptions({ input: { propertyId: property.id, from, to } }),
  );

  const startNew = (room: GridRoom, day: string) =>
    openNew(RECORDS.reservation.type, {
      propertyId: property.id,
      roomTypeId: room.roomTypeId,
      roomId: room.id,
      checkIn: day,
    });

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-3 sm:p-4">
      <CalendarToolbar
        from={from}
        today={today}
        onMove={setFrom}
        days={days}
        onDays={setDays}
        type={type}
        types={grid.data?.roomTypes ?? []}
        onType={setType}
      />
      <ErrorText error={grid.error} />
      {grid.isPending && <Skeleton className="min-h-48 flex-1" />}
      {grid.data &&
        (grid.data.rooms.length || grid.data.reservations.length ? (
          <>
            <CalendarGrid
              grid={grid.data}
              from={from}
              days={nightsOf(from, to)}
              type={type}
              onNew={can('pms.reservation.manage') ? startNew : undefined}
            />
            <CalendarLegend />
          </>
        ) : (
          <NoInventory hasTypes={Boolean(grid.data.roomTypes.length)} />
        ))}
    </div>
  );
};

export const CalendarPage = () => {
  const { t } = useTranslation('pms');

  return (
    <ScopedPage
      fixed
      icon={IconCalendar}
      crumbs={[{ label: t('Calendar') }]}
      actions={reservationAdd}
    >
      {(property) => <PropertyCalendar key={property.id} property={property} />}
    </ScopedPage>
  );
};
