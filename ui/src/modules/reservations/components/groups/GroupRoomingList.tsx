import { useMutation } from '@tanstack/react-query';
import { PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RoomSelect } from '@/rooms/components/RoomSelect.tsx';
import { useLostRoom } from '@/rooms/hooks/useLostRoom.ts';
import { withoutRoom } from '@/rooms/utils/lostRoom.ts';
import { pickedElsewhere } from '@/rooms/utils/roomChoices.ts';
import { roomOf } from '@/rooms/utils/roomOf.ts';
import { roomingGuestOf } from '@/reservations/utils/roomingGuest.ts';
import { PanelForm } from '~/components/Panel.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { RoomingGuest } from './RoomingGuest.tsx';

type Room = Outputs['reservation']['getGroup']['rooms'][number];

export const GroupRoomingList = ({
  group,
  rooms,
  done,
}: {
  group: Inputs['reservation']['getGroup'];
  rooms: Room[];
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  // Each row's room as staff pick it, so no other row offers it for the same nights.
  const [picks, setPicks] = useState(rooms);

  const pick = (id: string, roomId: string | null) =>
    setPicks((now) => now.map((row) => (row.id === id ? { ...row, roomId } : row)));

  // The list moves its own rooms together, so their saved rooms do not block one another.
  const except = rooms.map((room) => room.id);

  const saveList = useMutation(
    orpc.reservation.setRoomingList.mutationOptions({
      ...useAfterSave(done),
      ...useLostRoom((roomId) => setPicks((now) => withoutRoom(now, roomId))),
    }),
  );

  const save = (form: FormData) => {
    const changes = rooms.flatMap((room) => {
      const guest = roomingGuestOf(form, room.id);
      const roomId = roomOf(form, `${room.id}roomId`);

      const changed =
        guest && 'customerId' in guest
          ? guest.customerId !== room.guestId
          : Boolean(guest ?? room.guestId);

      return changed || room.roomId !== roomId
        ? [{ id: room.id, roomId, guest: changed ? guest : undefined }]
        : [];
    });

    if (!changes.length) {
      done();

      return;
    }

    return saveList.mutateAsync({ ...group, rooms: changes });
  };

  return (
    <PanelForm save={save} onCancel={done} pending={saveList.isPending} error={saveList.error}>
      {rooms.map((room) => (
        <PanelSection key={room.id} nested title={`${room.number} · ${room.roomTypeName}`}>
          <RoomSelect
            name={`${room.id}roomId`}
            propertyId={group.propertyId}
            roomTypeId={room.roomTypeId}
            defaultValue={room.roomId ?? undefined}
            noneLabel={t('Assign later')}
            stay={room}
            except={except}
            picked={pickedElsewhere(picks, room.id)}
            onChange={(roomId) => pick(room.id, roomId)}
          />
          <RoomingGuest
            prefix={room.id}
            initial={
              room.guestId
                ? { kind: 'existing', id: room.guestId, name: room.guestName ?? '' }
                : null
            }
          />
        </PanelSection>
      ))}
    </PanelForm>
  );
};
