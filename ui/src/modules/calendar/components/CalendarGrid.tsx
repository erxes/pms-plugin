import { ScrollArea } from 'erxes-ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CalendarGridProps, CalendarView } from '@/calendar/types/grid.ts';
import { columnsOf } from '@/calendar/utils/lanes.ts';
import { useCalendarDrag } from '@/calendar/hooks/useCalendarDrag.ts';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { MobileCalendar } from './CalendarBookingList.tsx';
import { CalendarHeader } from './CalendarHeader.tsx';
import { CalendarRoomTypeRows } from './CalendarRoomTypeRows.tsx';
import { CalendarUnassigned } from './CalendarUnassigned.tsx';

const CalendarTable = ({
  view,
  types,
}: {
  view: CalendarView;
  types: CalendarView['grid']['roomTypes'];
}) => {
  const { t } = useTranslation('pms');
  const cssVariables: Record<`--${string}`, string> = { '--days': String(view.columns.length) };

  return (
    <div
      className="hidden min-h-0 min-w-0 flex-1 rounded-lg border bg-background md:block"
      style={cssVariables}
    >
      <ScrollArea.Root gutter className="h-full min-h-0 min-w-0">
        <ScrollArea.Viewport render={<section />} aria-label={t('Calendar')} tabIndex={0}>
          <CalendarHeader columns={view.columns} />
          {types.map((roomType) => (
            <CalendarRoomTypeRows key={roomType.id} view={view} roomType={roomType} />
          ))}
        </ScrollArea.Viewport>
        <ScrollArea.Bar orientation="horizontal" className="opacity-100" />
        <ScrollArea.Bar />
      </ScrollArea.Root>
    </div>
  );
};

/** Each room type, its rooms, and the bookings, blocks and holds on their nights. */
export const CalendarGrid = ({ grid, from, timezone, days, type, onNew }: CalendarGridProps) => {
  const { can, readOnly } = useAccess();
  const drag = useCalendarDrag(grid.rooms);
  const [shown, setShown] = useState(false);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const canAssign = !readOnly && can('pms.reservation.manage');
  const selected = grid.roomTypes.find(({ id }) => id === type);
  const types = selected ? [selected] : grid.roomTypes;

  const visible = grid.reservations.filter(
    (booking) => !selected || booking.roomTypeId === selected.id,
  );

  const waiting = visible.filter(
    (booking) =>
      !booking.roomId && (booking.status === 'confirmed' || booking.status === 'pending'),
  );

  const booking = shown && canAssign ? waiting.find((row) => row.id === bookingId) : undefined;

  const rooms = useQuery(
    orpc.calendar.assignableRooms.queryOptions({
      input: { reservationId: booking?.id ?? '' },
      enabled: Boolean(booking),
    }),
  );

  const save = useMutation(
    orpc.reservation.assignRoom.mutationOptions(useAfterChange(() => setBookingId(null))),
  );

  const assign = (roomId: string) => {
    if (booking) save.mutate({ id: booking.id, roomId });
  };

  const view: CalendarView = {
    grid,
    from,
    timezone,
    columns: columnsOf(days, grid.today),
    canAssign,
    canMove: !readOnly && can('pms.stay.manage'),
    onNew,
    drag,
    ...(booking && {
      assignment: {
        reservation: booking,
        roomIds: new Set(rooms.data?.map((room) => room.id)),
        assign,
        pending: save.isPending,
      },
    }),
  };

  return (
    <>
      <CalendarUnassigned
        reservations={waiting}
        rooms={grid.rooms}
        shown={shown}
        onToggle={() => setShown(!shown)}
        editable={canAssign}
        selected={booking}
        onSelect={setBookingId}
        choices={rooms.data ?? []}
        loading={Boolean(booking) && rooms.isPending}
        pending={save.isPending}
        error={rooms.error}
        assign={assign}
      />
      <MobileCalendar days={days} today={grid.today} reservations={visible} rooms={grid.rooms} />
      <CalendarTable view={view} types={types} />
    </>
  );
};
