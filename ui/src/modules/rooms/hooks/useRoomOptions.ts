import { skipToken, useQuery } from '@tanstack/react-query';
import { useLabel } from '~/lib/format.ts';
import { refetchAtHoldChange } from '~/lib/holdChange.ts';
import { useHotelToday } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import type { RoomSelectProps } from '@/rooms/types/pickers.ts';
import { roomChoicesOf } from '@/rooms/utils/roomChoices.ts';

/**
 * The rooms a picker offers. Every row of a form asks the same two questions (the property's
 * rooms, and with dates the nights each is busy), so the form sends one request of each.
 */
export const useRoomOptions = ({
  propertyId,
  roomTypeId,
  exclude,
  readyOnly,
  defaultValue,
  stay,
  except = [],
  picked,
}: Omit<RoomSelectProps, 'name' | 'onChange' | 'noneLabel' | 'label'>) => {
  const valueName = useLabel();
  const today = useHotelToday(propertyId);

  const rooms = useQuery(
    orpc.room.list.queryOptions({ input: propertyId ? { propertyId } : skipToken }),
  );

  // A stay that ends on or before it starts asks nothing: the picker says to fix the dates.
  const datesWrong = Boolean(stay && stay.checkIn >= stay.checkOut);
  const asksBusy = Boolean(propertyId && stay && !datesWrong);

  const busy = useQuery({
    ...orpc.availability.rooms.queryOptions({
      input:
        propertyId && stay && asksBusy
          ? { propertyId, from: stay.checkIn, to: stay.checkOut, except }
          : skipToken,
    }),
    refetchInterval: refetchAtHoldChange,
  });

  const { ids, empty } = roomChoicesOf({
    rooms: rooms.data?.items ?? [],
    busy: stay ? (busy.data?.rooms ?? []) : undefined,
    stay,
    roomTypeId,
    picked,
    exclude,
    readyOnly,
  });

  // Every room is named, so a kept choice reads right while the offer cannot be worked out. The
  // room's state is today's, so it shows only for a stay under way or starting today: a later
  // stay is offered only rooms free on its nights, whatever they are today.
  const statedToday = !stay || stay.checkIn <= today;

  const names: Record<string, string> = Object.fromEntries(
    (rooms.data?.items ?? []).map((room) => [
      room.id,
      statedToday ? `${room.number} · ${valueName(room.state)}` : room.number,
    ]),
  );

  const numbers: Record<string, string> = Object.fromEntries(
    (rooms.data?.items ?? []).map((room) => [room.id, room.number]),
  );

  const chosen = defaultValue && ids.includes(defaultValue) ? defaultValue : undefined;
  const ready = Boolean(rooms.data && (!stay || (asksBusy && busy.data)));

  return {
    pending: rooms.isPending || (asksBusy && busy.isPending),
    ready,
    datesWrong,
    error: rooms.error ?? (asksBusy ? busy.error : null),
    ids,
    names,
    numbers,
    chosen,
    empty,
  };
};
