import { Skeleton } from 'erxes-ui';
import { type ActiveProperty, ErrorText, PageBody } from '~/components/Page.tsx';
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
      {grid.data &&
      !(grid.data.rooms.length || grid.data.reservations.length || grid.data.holds.length) ? (
        // Setting up the first rooms is a page of its own, at the dashboard width, and scrolls.
        <div className="@container min-h-0 flex-1 overflow-y-auto">
          <PageBody width="wide" className="min-h-full">
            <ErrorText error={grid.error} />
            <NoInventory
              property={property}
              days={nights}
              today={today}
              hasTypes={Boolean(grid.data.roomTypes.length)}
            />
          </PageBody>
        </div>
      ) : (
        <PageBody width="full" className="min-h-0 flex-1">
          <ErrorText error={grid.error} />
          {grid.isPending && <Skeleton className="min-h-48 flex-1" />}
          {grid.data && (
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
          )}
        </PageBody>
      )}
    </>
  );
};
