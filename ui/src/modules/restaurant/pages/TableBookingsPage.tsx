import { addDays, todayIn } from '@pms/api/dates';
import {
  IconCalendar,
  IconCalendarEvent,
  IconChevronLeft,
  IconChevronRight,
  IconPlus,
} from '@tabler/icons-react';
import { Button, DatePicker, Popover, Skeleton, toIsoDay, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { usePickerText } from '~/components/DateRows.tsx';
import { type ActiveProperty, ErrorText, ScopedPage } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useProperty } from '~/lib/property.tsx';
import { momentOf } from '@/restaurant/components/bookings/bookingTime.ts';
import { BookingTimeline } from '@/restaurant/components/bookings/timeline/Timeline.tsx';
import { OutletTabs } from '@/restaurant/components/screen/Screen.tsx';
import { NoOutlets } from '@/restaurant/components/SetUp.tsx';
import { useNewBooking } from '@/restaurant/hooks/useBookings.ts';
import { useOutletChoice } from '@/restaurant/hooks/useOutletChoice.ts';

const DAY_QUERY = 'day';

/** The day the timeline shows, kept in the address: the property's today until stepped. */
const useDay = (timezone: string) => {
  const [params, setParams] = useSearchParams();
  const today = todayIn(timezone);
  const day = params.get(DAY_QUERY) ?? today;

  const setDay = (next: string) =>
    setParams(
      (now) => {
        now.set(DAY_QUERY, next);

        return now;
      },
      { replace: true },
    );

  return { day, today, setDay };
};

/** The day as a button that opens a calendar to pick another. */
const DayButton = ({ day, onPick }: { day: string; onPick: (day: string) => void }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<Button variant="outline" />}>
        <IconCalendar aria-hidden />
        <span className="sr-only">{t('Date')} </span>
        {format.date(`${day}T00:00:00`, 'EEE, MMM d')}
      </Popover.Trigger>
      <Popover.Content align="start" variant="compact">
        <DatePicker
          {...usePickerText()}
          inline
          clearable={false}
          value={day}
          onChange={(picked) => {
            if (picked instanceof Date) {
              onPick(toIsoDay(picked));
              setOpen(false);
            }
          }}
        />
      </Popover.Content>
    </Popover>
  );
};

/** Back a day, today, forward a day, and any day picked. */
const DayBar = ({ day, today, setDay }: ReturnType<typeof useDay>) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('Previous day')}
        onClick={() => setDay(addDays(day, -1))}
      >
        <IconChevronLeft />
      </Button>
      <Button variant="outline" disabled={day === today} onClick={() => setDay(today)}>
        {t('Today')}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('Next day')}
        onClick={() => setDay(addDays(day, 1))}
      >
        <IconChevronRight />
      </Button>
      <DayButton day={day} onPick={setDay} />
    </div>
  );
};

const Bookings = ({ property }: { property: ActiveProperty }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { outlet, query } = useOutletChoice(property.id);
  const days = useDay(property.timezone);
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
