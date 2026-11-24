import { IconArrowsExchange, IconBed } from '@tabler/icons-react';
import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Bar } from '@/calendar/types/grid.ts';
import { useOpenReservationAction } from '@/reservations/hooks/useReservationAction.ts';

/** The bar's room button: assign, change or move the room, opening the reservation's form. */
export const CalendarBarRoomAction = ({
  id,
  title,
  roomAction,
}: {
  id: string;
  title: string;
  roomAction: NonNullable<Bar['roomAction']>;
}) => {
  const { canOpen } = useOpenRecord();
  const openAction = useOpenReservationAction();
  const { t } = useTranslation('pms');

  if (!canOpen) return null;

  const name = t(roomAction);
  const RoomIcon = roomAction === 'Assign room' ? IconBed : IconArrowsExchange;

  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-6 shrink-0 self-center"
      aria-label={`${name} · ${title}`}
      title={name}
      onClick={() => openAction(id, roomAction === 'Move room' ? 'move' : 'room')}
    >
      <RoomIcon aria-hidden />
    </Button>
  );
};
