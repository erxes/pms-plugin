import { useMutation } from '@tanstack/react-query';
import { useConfirm, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Drop } from '@/calendar/types/drag.ts';
import type { GridRoom } from '@/calendar/types/grid.ts';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

/** Saves a drop after the member confirms it, saying what will change. */
export const useSaveDrop = (rooms: GridRoom[]) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { confirm } = useConfirm();
  const options = useConfirmLabels();
  const after = useAfterChange();
  const modify = useMutation(orpc.reservation.modify.mutationOptions(after));
  const move = useMutation(orpc.stay.move.mutationOptions(after));
  const extend = useMutation(orpc.stay.extend.mutationOptions(after));
  const roomOf = (id: string | null) => rooms.find((room) => room.id === id)?.number ?? '';
  const day = (value: string) => format.date(`${value}T00:00:00`);

  const messageOf = (drop: Drop, number: string) => {
    if (drop.kind === 'move') {
      return t('calendar-drag-move', 'Move {{number}} to room {{room}}?', {
        number,
        room: roomOf(drop.roomId),
      });
    }

    if (drop.kind === 'extend') {
      return t('calendar-drag-extend', 'Extend {{number}} to check out on {{checkOut}}?', {
        number,
        checkOut: day(drop.checkOut),
      });
    }

    return t(
      'calendar-drag-booking',
      'Change {{number}} to room {{room}}, {{checkIn}} to {{checkOut}}?',
      {
        number,
        room: roomOf(drop.roomId),
        checkIn: day(drop.checkIn),
        checkOut: day(drop.checkOut),
      },
    );
  };

  const run = (drop: Drop) => {
    if (drop.kind === 'move') move.mutate({ id: drop.id, roomId: drop.roomId });
    else if (drop.kind === 'extend') extend.mutate({ id: drop.id, checkOut: drop.checkOut });
    else modify.mutate(drop);
  };

  return (drop: Drop, number: string) =>
    void confirm({ message: messageOf(drop, number), options }).then(() => run(drop));
};
