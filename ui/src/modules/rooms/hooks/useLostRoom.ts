import { useQueryClient } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';
import { lostRoomOf } from '@/rooms/utils/lostRoom.ts';

/**
 * A save refused because another desk took or blocked the room asks the pickers again, so the
 * lost room leaves them; `onLost` lets the form drop that one choice and keep the rest.
 */
export const useLostRoom = (onLost?: (roomId: string) => void) => {
  const queryClient = useQueryClient();

  return {
    onError: (error: unknown) => {
      const roomId = lostRoomOf(error);

      if (!roomId) return;

      void queryClient.invalidateQueries({ queryKey: orpc.availability.rooms.key() });
      onLost?.(roomId);
    },
  };
};
