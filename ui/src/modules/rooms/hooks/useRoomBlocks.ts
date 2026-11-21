import { useQuery } from '@tanstack/react-query';
import type { Room } from '~/lib/api.ts';
import { useHotelToday } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';

export const useRoomBlocks = (room: Room | undefined, open: boolean) => {
  const blocks = useQuery({
    ...orpc.room.blocks.queryOptions({
      input: { propertyId: room?.propertyId ?? '', roomId: room?.id, open },
    }),
    enabled: Boolean(room),
  });

  const today = useHotelToday(room?.propertyId);
  const items = blocks.data?.items ?? [];

  return {
    ...blocks,
    items,
    // The block in force at the hotel today, the newest when several overlap.
    current: items
      .filter(
        (block) =>
          !block.releasedAt && block.fromDate <= today && (!block.toDate || block.toDate > today),
      )
      .toSorted((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0],
  };
};
