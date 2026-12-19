import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { DetailRow, PanelForm, RowInput, RowSelect, RowSwitch } from '~/components/Panel.tsx';
import type { Room } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { usePropertyAtOpen } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { PropertyInput } from '@/rooms/Pickers.tsx';
import type { RoomDefaults } from '@/rooms/types/roomForm.ts';
import { fieldsOf } from '@/rooms/utils/roomFields.ts';

const PropertyName = ({ id }: { id: string }) => {
  const { t } = useTranslation('pms');
  const property = useQuery(orpc.property.get.queryOptions({ input: { id } }));

  return (
    <DetailRow label={t('Property')} icon={FIELD_ICONS.property}>
      {property.data?.name}
    </DetailRow>
  );
};

/** A lone room type is the only answer; with several, the member picks one on purpose. */
const onlyOne = (types: { id: string }[]) => (types.length === 1 ? types[0]?.id : undefined);

export const RoomPlace = ({ room, defaults }: { room?: Room; defaults: RoomDefaults }) => {
  const { t } = useTranslation('pms');
  const { property } = usePropertyAtOpen();
  const propertyId = room?.propertyId ?? defaults.propertyId ?? property?.id;

  const roomTypes = useQuery(
    orpc.roomType.list.queryOptions({ input: propertyId ? { propertyId } : skipToken }),
  );

  const shown = roomTypes.data?.items ?? [];
  const preferred = room?.roomTypeId ?? defaults.roomTypeId;

  return (
    <>
      {room ? <PropertyName id={room.propertyId} /> : <PropertyInput value={propertyId} />}
      <RowSelect
        key={propertyId}
        label={t('Room type')}
        icon={FIELD_ICONS.roomType}
        name="roomTypeId"
        required
        placeholder={t('Choose a room type')}
        options={shown.map((type) => type.id)}
        names={Object.fromEntries(shown.map((type) => [type.id, type.name]))}
        defaultValue={
          roomTypes.isPending
            ? preferred
            : (shown.find((type) => type.id === preferred)?.id ?? onlyOne(shown))
        }
        loading={roomTypes.isPending}
        hint={
          roomTypes.data && !shown.length
            ? t('no-room-types-in-property', 'Add a room type to the property first.')
            : undefined
        }
      />
    </>
  );
};

export const RoomFields = ({ room }: { room?: Room }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RowInput
        label={t('Building')}
        icon={FIELD_ICONS.address}
        name="building"
        defaultValue={room?.building}
      />
      <RowInput
        label={t('Floor')}
        icon={FIELD_ICONS.floor}
        name="floor"
        defaultValue={room?.floor}
      />
      <RowSwitch
        label={t('Sellable')}
        icon={FIELD_ICONS.status}
        name="sellable"
        hint={t('sellable-hint', 'Off: guests can’t book it')}
        defaultChecked={room?.sellable ?? true}
      />
    </>
  );
};

export const RoomForm = ({
  room,
  defaults = {},
  readOnly,
  onSaved,
  onCancel,
}: {
  room?: Room;
  defaults?: RoomDefaults;
  readOnly?: boolean;
  onSaved?: (room: Room) => void;
  onCancel?: () => void;
}) => {
  const { t } = useTranslation('pms');
  const after = useAfterChange(onSaved);
  const create = useMutation(orpc.room.create.mutationOptions(after));
  const update = useMutation(orpc.room.update.mutationOptions(after));
  const { error, isPending } = room ? update : create;

  const save = (form: FormData) => {
    if (room) return update.mutateAsync({ id: room.id, ...fieldsOf(form) });

    return create.mutateAsync({ propertyId: text(form, 'propertyId'), ...fieldsOf(form) });
  };

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={isPending}
      error={error}
      readOnly={readOnly}
      submit={room ? undefined : t('Create room')}
      next={
        room
          ? undefined
          : t('room-next', 'It joins the calendar and front desk as vacant and clean.')
      }
    >
      <RowInput
        label={t('Number')}
        icon={FIELD_ICONS.number}
        name="number"
        required
        defaultValue={room?.number}
      />
      <RoomPlace room={room} defaults={defaults} />
      <RoomFields room={room} />
    </PanelForm>
  );
};
