import { todayIn } from '@pms/api/dates';
import { IconCalendarEvent, IconPlus } from '@tabler/icons-react';
import { Button, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type ActiveProperty, ErrorText, ScopedPage } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useProperty } from '~/lib/property.tsx';
import { momentOf } from '@/restaurant/components/bookings/bookingTime.ts';
import { DayBar } from '@/restaurant/components/DayBar.tsx';
import { BookingTimeline } from '@/restaurant/components/bookings/timeline/Timeline.tsx';
import { OutletTabs } from '@/restaurant/components/screen/Screen.tsx';
import { NoOutlets } from '@/restaurant/components/SetUp.tsx';
import { useNewBooking } from '@/restaurant/hooks/useBookings.ts';
import { useDay } from '@/restaurant/hooks/useDay.ts';
import { useOutletChoice } from '@/restaurant/hooks/useOutletChoice.ts';

const Bookings = ({ property }: { property: ActiveProperty }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { outlet, query } = useOutletChoice(property.id);
  const days = useDay(todayIn(property.timezone));
  const book = useNewBooking();

  if (query.error) return <ErrorText error={query.error} />;

  if (query.isPending) return <Skeleton className="m-4 h-56" />;

  if (!outlet) return <NoOutlets />;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DayBar {...days} />
        {can('pms.table_booking.manage') && (
          <Button
            onClick={() =>
              book({
                outletId: outlet.id,
                // Another day's booking starts when the outlet opens; today's at the next quarter.
                ...(days.day === days.today
                  ? {}
                  : { startsAt: momentOf(days.day, outlet.opensAt, outlet.timezone) }),
              })
            }
          >
            <IconPlus />
            {t('New booking')}
          </Button>
        )}
      </div>
      <BookingTimeline key={outlet.id} outlet={outlet} day={days.day} />
    </div>
  );
};

/** The outlet's table bookings for a day, as a timeline of its tables. */
export const TableBookingsPage = () => {
  const { t } = useTranslation('pms');
  const scope = useProperty();

  return (
    <ScopedPage
      scope={scope}
      fixed
      icon={IconCalendarEvent}
      crumbs={[{ label: t('Table bookings') }]}
      nav={scope.property && <OutletTabs propertyId={scope.property.id} />}
    >
      {(property) => <Bookings key={property.id} property={property} />}
    </ScopedPage>
  );
};
