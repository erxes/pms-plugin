import { useMutation } from '@tanstack/react-query';
import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RoomSelect } from '@/rooms/components/RoomSelect.tsx';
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
  const saveList = useMutation(orpc.reservation.setRoomingList.mutationOptions(useAfterSave(done)));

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

    if (changes.length) saveList.mutate({ ...group, rooms: changes });
    else done();
  };

  return (
    <PanelForm save={save} onCancel={done} pending={saveList.isPending} error={saveList.error}>
      {rooms.map((room) => (
        <PanelSection key={room.id} nested title={`${room.number} · ${room.roomTypeName}`}>
          <RoomSelect
            name={`${room.id}roomId`}
            propertyId={group.propertyId}
            defaultValue={room.roomId ?? undefined}
            noneLabel={t('Assign later')}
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
