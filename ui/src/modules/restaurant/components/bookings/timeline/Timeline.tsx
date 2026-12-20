import { IconCalendarOff } from '@tabler/icons-react';
import { useQueries } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { orpc } from '~/orpc.ts';
import { type DayWindow, windowOf } from '@/restaurant/components/bookings/bookingTime.ts';
import { NoHalls } from '@/restaurant/components/SetUp.tsx';
import { useBookingRange, useNewBooking } from '@/restaurant/hooks/useBookings.ts';
import { useHalls } from '@/restaurant/hooks/useRestaurant.ts';
import type { Floor, Outlet, TableBooking } from '@/restaurant/types.ts';
import { TimelineGrid, TimelineHours, TimelineRow } from './TimelineRows.tsx';
import { type BlockDrag, useBlockDrag } from './useBlockDrag.ts';
import { useDayFocus } from './useDayFocus.ts';

/** Tables in the order their names count: 2 before 10. */
const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, undefined, { numeric: true });

/** One hall's rows: the hall itself, for whole-hall bookings, then each of its tables. */
const HallRows = ({
  outlet,
  floor,
  bookings,
  window,
  drag,
}: {
  outlet: Outlet;
  floor: Floor;
  bookings: TableBooking[];
  window: DayWindow;
  drag: BlockDrag;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const book = useNewBooking();
  const mine = bookings.filter((booking) => booking.hallId === floor.id);
  const bookable = can('pms.table_booking.manage');
  const shared = { window, timezone: outlet.timezone, drag, hallId: floor.id };

  return (
    <>
      <TimelineRow
        {...shared}
        heading
        label={floor.name}
        detail={floor.bookable ? t('Whole room') : undefined}
        bookings={mine.filter((booking) => booking.wholeHall)}
        onBook={
          bookable && floor.bookable
            ? (startsAt) =>
                book({ outletId: outlet.id, hallId: floor.id, wholeHall: true, startsAt })
            : null
        }
      />
      {floor.tables.toSorted(byName).map((table) => (
        <TimelineRow
          {...shared}
          key={table.id}
          label={table.name}
          detail={t('{{count}} seats', { count: table.seats })}
          tableId={table.id}
          bookings={mine.filter((booking) => booking.tableIds.includes(table.id))}
          onBook={
            bookable
              ? (startsAt) =>
                  book({ outletId: outlet.id, hallId: floor.id, tableIds: [table.id], startsAt })
              : null
          }
        />
      ))}
    </>
  );
};

/**
 * The day's bookings as a PMS draws them: a row per table under its hall, the outlet's hours
 * across. A click on an empty slot books it; a booking drags to another time or table.
 */
export const BookingTimeline = ({ outlet, day }: { outlet: Outlet; day: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const window = windowOf(outlet, day, outlet.timezone);
  const halls = useHalls(outlet);

  const floors = useQueries({
    queries: (halls.data ?? []).map((hall) =>
      orpc.outlet.hall.queryOptions({ input: { id: hall.id } }),
    ),
  });

  const bookings = useBookingRange(outlet, window.from, window.to);
  const drag = useBlockDrag(window);

  const box = useDayFocus(
    window,
    bookings.data?.map((booking) => booking.startsAt),
  );

  // Narrower hours below 1280px, so a 1024px screen shows most of the evening.
  const track: Record<`--${string}`, string> = {
    '--track': `${window.hours.length * 6}rem`,
    '--track-narrow': `${window.hours.length * 4}rem`,
  };

  const drawn = floors.flatMap((floor) => (floor.data ? [floor.data] : []));
  const failure = halls.error ?? floors.find((floor) => floor.error)?.error ?? bookings.error;

  if (failure) return <ErrorText error={failure} />;

  if (halls.isPending || floors.some((floor) => floor.isPending)) {
    return <Skeleton className="h-96" />;
  }

  if (!drawn.length) {
    return (
      <NoHalls hint={t('timeline-no-halls', 'Draw a hall and its tables, then book them here.')} />
    );
  }

  return (
    // A native scroll box: the hours and row names stick inside it as it scrolls both ways.
    <div ref={box} className="min-h-0 flex-1 overflow-auto rounded-lg border bg-background">
      <div style={track} className="relative min-w-(--track-narrow) xl:min-w-(--track)">
        <TimelineHours window={window} />
        <div className="relative">
          <TimelineGrid window={window} />
          {drawn.map((floor) => (
            <HallRows
              key={floor.id}
              outlet={outlet}
              floor={floor}
              bookings={bookings.data ?? []}
              window={window}
              drag={drag}
            />
          ))}
        </div>
      </div>
      {bookings.data && !bookings.data.length && (
        // Kept under the rows, in view however far the hours scroll.
        <div className="sticky left-0 w-full py-6">
          <Blank
            icon={IconCalendarOff}
            title={t('timeline-no-bookings', 'No bookings this day')}
            hint={
              !drawn.some((floor) => floor.tables.length || floor.bookable)
                ? t(
                    'timeline-no-tables',
                    'These halls have no tables yet: draw them on a hall’s floor plan to book them.',
                  )
                : can('pms.table_booking.manage')
                  ? t('timeline-no-bookings-hint', 'Click a free slot on a table’s row to book it.')
                  : t(
                      'timeline-no-bookings-view',
                      'Bookings made for this day show on the rows above.',
                    )
            }
          />
        </div>
      )}
    </div>
  );
};
