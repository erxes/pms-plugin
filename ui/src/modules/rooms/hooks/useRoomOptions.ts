import { skipToken, useQuery } from '@tanstack/react-query';
import { useLabel } from '~/lib/format.ts';
import { refetchAtHoldChange } from '~/lib/holdChange.ts';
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

  const rooms = useQuery(
    orpc.room.list.queryOptions({ input: propertyId ? { propertyId } : skipToken }),
  );

  const busy = useQuery({
    ...orpc.availability.rooms.queryOptions({
      input:
        propertyId && stay && stay.checkIn < stay.checkOut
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

  const names: Record<string, string> = Object.fromEntries(
    (rooms.data?.items ?? [])
      .filter((room) => ids.includes(room.id))
      .map((room) => [room.id, `${room.number} · ${valueName(room.state)}`]),
  );

  const chosen = defaultValue && ids.includes(defaultValue) ? defaultValue : undefined;
  const ready = Boolean(rooms.data && (!stay || busy.data));

  return {
    pending: rooms.isPending || (Boolean(stay) && busy.isPending),
    ready,
    ids,
    names,
    chosen,
    empty,
  };
};
