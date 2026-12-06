import { skipToken, useQuery } from '@tanstack/react-query';
import { useLabel } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { READY } from '@/rooms/constants/pickers.ts';
import type { RoomSelectProps } from '@/rooms/types/pickers.ts';

export const useRoomOptions = ({
  propertyId,
  roomTypeId,
  exclude,
  readyOnly,
  defaultValue,
}: Pick<
  RoomSelectProps,
  'propertyId' | 'roomTypeId' | 'exclude' | 'readyOnly' | 'defaultValue'
>) => {
  const valueName = useLabel();

  const rooms = useQuery(
    orpc.room.list.queryOptions({ input: propertyId ? { propertyId, roomTypeId } : skipToken }),
  );

  const shown = (rooms.data?.items ?? []).filter(
    (room) => room.id !== exclude && (!readyOnly || READY.includes(room.state)),
  );

  const ids = shown.map((room) => room.id);

  const names: Record<string, string> = Object.fromEntries(
    shown.map((room) => {
      return [room.id, `${room.number} · ${valueName(room.state)}`];
    }),
  );

  const chosen = defaultValue && ids.includes(defaultValue) ? defaultValue : undefined;

  return { rooms, ids, names, chosen };
};
