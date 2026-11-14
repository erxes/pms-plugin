import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  FormInput,
  FormSelect,
  FormSheet,
  FormSwitch,
  FormTextarea,
  SaveForm,
} from '../components/Forms.tsx';
import type { Room, RoomType } from '../lib/api.ts';
import { checked, text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

const fieldsOf = (form: FormData) => ({
  roomTypeId: text(form, 'roomTypeId'),
  number: text(form, 'number'),
  building: text(form, 'building'),
  floor: text(form, 'floor'),
  sellable: checked(form, 'sellable'),
  notes: text(form, 'notes'),
});

const Fields = ({ room, roomTypes }: { room?: Room; roomTypes: RoomType[] }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <FormInput label={t('Number')} name="number" required defaultValue={room?.number} />
        <FormSelect
          label={t('Room type')}
          name="roomTypeId"
          required
          options={roomTypes.map((type) => type.id)}
          names={Object.fromEntries(roomTypes.map((type) => [type.id, type.name]))}
          defaultValue={room?.roomTypeId ?? roomTypes[0]?.id}
        />
        <FormInput label={t('Building')} name="building" defaultValue={room?.building} />
        <FormInput label={t('Floor')} name="floor" defaultValue={room?.floor} />
      </div>
      <FormSwitch label={t('Sellable')} name="sellable" defaultChecked={room?.sellable ?? true} />
      <FormTextarea label={t('Notes')} name="notes" rows={3} defaultValue={room?.notes} />
    </>
  );
};

export const RoomSheet = ({
  propertyId,
  room,
  roomTypes,
  open,
  onClose,
}: {
  propertyId: string;
  room?: Room;
  roomTypes: RoomType[];
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const after = useAfterChange(onClose);
  const create = useMutation(orpc.room.create.mutationOptions(after));
  const update = useMutation(orpc.room.update.mutationOptions(after));
  const { error, isPending } = room ? update : create;

  const save = (form: FormData) => {
    if (room) update.mutate({ id: room.id, ...fieldsOf(form) });
    else create.mutate({ propertyId, ...fieldsOf(form) });
  };

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title={room ? t('Room {{number}}', { number: room.number }) : t('New room')}
    >
      <SaveForm save={save} error={error} pending={isPending}>
        {roomTypes.length ? (
          <Fields room={room} roomTypes={roomTypes} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {t('no-room-types', 'Add a room type to the property first.')}
          </p>
        )}
      </SaveForm>
    </FormSheet>
  );
};
