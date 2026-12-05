import { Skeleton } from 'erxes-ui';
import { type ActiveProperty, ErrorText } from '~/components/Page.tsx';
import { usePropertyCalendar } from '@/calendar/hooks/usePropertyCalendar.ts';
import { CalendarGrid } from './CalendarGrid.tsx';
import { CalendarLegend, CalendarToolbar } from './CalendarToolbar.tsx';
import { NoInventory } from './NoInventory.tsx';

export const PropertyCalendar = ({ property }: { property: ActiveProperty }) => {
  const {
    today,
    from,
    days,
    type,
    setFrom,
    setDays,
    setRange,
    setType,
    grid,
    nights,
    openReservation,
  } = usePropertyCalendar(property);

  return (
    <>
      <CalendarToolbar
        from={from}
        today={today}
        onMove={setFrom}
        days={days}
        onDays={setDays}
        onRange={setRange}
        type={type}
        types={grid.data?.roomTypes ?? []}
        onType={setType}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-3 sm:p-4">
        <ErrorText error={grid.error} />
        {grid.isPending && <Skeleton className="min-h-48 flex-1" />}
        {grid.data &&
          (grid.data.rooms.length || grid.data.reservations.length || grid.data.holds.length ? (
            <>
              <CalendarGrid
                grid={grid.data}
                from={from}
                timezone={property.timezone}
                days={nights}
                type={type}
                onNew={openReservation}
              />
              <CalendarLegend />
            </>
          ) : (
            <NoInventory
              property={property}
              days={nights}
              today={today}
              hasTypes={Boolean(grid.data.roomTypes.length)}
            />
          ))}
      </div>
    </>
  );
};
