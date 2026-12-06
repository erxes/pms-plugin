import { nightsOf } from '@pms/api/dates';
import { useQuery } from '@tanstack/react-query';
import { useOpenRecord } from 'erxes-ui';
import type { ActiveProperty } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { refetchAtHoldChange } from '~/lib/holdChange.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useCalendarState } from '@/calendar/states/useCalendarState.ts';
import type { GridRoom } from '@/calendar/types/grid.ts';

export const usePropertyCalendar = (property: ActiveProperty) => {
  const { can } = useAccess();
  const { openNew } = useOpenRecord();

  const { today, from, to, days, type, setFrom, setDays, setRange, setType } = useCalendarState(
    property.timezone,
  );

  const grid = useQuery({
    ...orpc.calendar.grid.queryOptions({ input: { propertyId: property.id, from, to } }),
    refetchOnWindowFocus: true,
    refetchInterval: refetchAtHoldChange,
  });

  const startNew = (room: GridRoom, day: string) =>
    openNew(RECORDS.reservation.type, {
      propertyId: property.id,
      roomTypeId: room.roomTypeId,
      roomId: room.id,
      checkIn: day,
    });

  return {
    today,
    from,
    days,
    type,
    setFrom,
    setDays,
    setRange,
    setType,
    grid,
    nights: nightsOf(from, to),
    openReservation: can('pms.reservation.manage') ? startNew : undefined,
  };
};
