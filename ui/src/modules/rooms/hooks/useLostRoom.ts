import { useQueryClient } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';
import { lostRoomOf, roomsWentOf } from '@/rooms/utils/lostRoom.ts';

/**
 * A save refused because another desk took or blocked the room, or the last rooms of a type, asks
 * the pickers and room counts again, so what went leaves them; `onLost` lets the form drop that one choice and keep the rest.
 */
export const useLostRoom = (onLost?: (roomId: string) => void) => {
  const queryClient = useQueryClient();

  return {
    onError: (error: unknown) => {
      if (!roomsWentOf(error)) return;

      // The pickers and the "N left" counts both ask again.
      void queryClient.invalidateQueries({ queryKey: orpc.availability.rooms.key() });
      void queryClient.invalidateQueries({ queryKey: orpc.availability.search.key() });

      const roomId = lostRoomOf(error);

      if (roomId) onLost?.(roomId);
    },
  };
};
