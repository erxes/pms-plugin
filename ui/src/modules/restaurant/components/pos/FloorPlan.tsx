import { footprintCorners } from '@pms/api/outline';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { orpc } from '~/orpc.ts';
import { Fixtures } from '@/restaurant/components/floor/Fixtures.tsx';
import { boundsOf } from '@/restaurant/components/floor/geometry.ts';
import { Room } from '@/restaurant/components/floor/Room.tsx';
import { NoTables } from '@/restaurant/components/SetUp.tsx';
import { useUpcomingBookings } from '@/restaurant/hooks/useBookings.ts';
import type {
  CheckListed,
  Floor,
  FloorTable,
  Hall,
  Outlet,
  TableBooking,
} from '@/restaurant/types.ts';
import { type FloorActions, TableMark } from './FloorTableMark.tsx';

const Drawing = ({
  floor,
  checks,
  bookings,
  timezone,
  actions,
}: {
  floor: Floor;
  checks: CheckListed[];
  bookings: TableBooking[];
  timezone: string;
  actions: FloorActions;
}) => {
  const { t } = useTranslation('pms');
  const byTable = Map.groupBy(checks, (check) => check.tableId);

  const bookingAt = (table: FloorTable) =>
    bookings.find(
      (booking) =>
        booking.tableIds.includes(table.id) || (booking.wholeHall && booking.hallId === floor.id),
    );

  const view = boundsOf(
    [...floor.outline, ...floor.tables.flatMap((table) => footprintCorners(table))],
    1.5,
  );

  return (
    <div className="h-96 overflow-hidden rounded-lg border bg-muted/30 sm:h-120 2xl:h-160">
      <Room
        outline={floor.outline}
        view={view}
        label={t('floor-of', 'Floor plan of {{hall}}', { hall: floor.name })}
      >
        <Fixtures fixtures={floor.fixtures} />
        {floor.tables.map((table) => (
          <TableMark
            key={table.id}
            table={table}
            checks={byTable.get(table.id) ?? []}
            booking={bookingAt(table)}
            timezone={timezone}
            actions={actions}
          />
        ))}
      </Room>
    </div>
  );
};

/** One hall as drawn, every table marked by the checks open at it or a booking within the hour. */
export const FloorPlan = ({
  outlet,
  hall,
  checks,
  actions,
}: {
  outlet: Outlet;
  hall: Hall;
  checks: CheckListed[];
  actions: FloorActions;
}) => {
  const floor = useQuery(orpc.outlet.hall.queryOptions({ input: { id: hall.id } }));
  const bookings = useUpcomingBookings(outlet.id);

  if (floor.error) return <ErrorText error={floor.error} />;

  if (!floor.data) return <Skeleton className="h-96" />;

  if (!floor.data.tables.length) return <NoTables hall={hall} />;

  return (
    <Drawing
      floor={floor.data}
      checks={checks}
      bookings={bookings.data ?? []}
      timezone={outlet.timezone}
      actions={actions}
    />
  );
};
