import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DetailRow,
  PanelForm,
  RowInput,
  RowSelect,
  RowSwitch,
  RowTextarea,
} from '~/components/Panel.tsx';
import type { Room } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { PropertyRow } from './Pickers.tsx';

export const ROOM_STATES = [
  'vacant_clean',
  'vacant_dirty',
  'inspected',
  'occupied',
  'out_of_order',
  'out_of_service',
] as const satisfies Room['state'][];

interface RoomDefaults {
  propertyId?: string;
  roomTypeId?: string;
}

const fieldsOf = (form: FormData) => ({
  roomTypeId: text(form, 'roomTypeId'),
  number: text(form, 'number'),
  building: text(form, 'building'),
  floor: text(form, 'floor'),
  sellable: checked(form, 'sellable'),
  notes: text(form, 'notes'),
});

const PropertyName = ({ id }: { id: string }) => {
  const { t } = useTranslation('pms');
  const property = useQuery(orpc.property.get.queryOptions({ input: { id } }));

  return (
    <DetailRow label={t('Property')} icon={FIELD_ICONS.property}>
      {property.data?.name}
    </DetailRow>
  );
};

const Place = ({ room, defaults }: { room?: Room; defaults: RoomDefaults }) => {
  const { t } = useTranslation('pms');
  const { property } = useProperty();
  const [chosen, setChosen] = useState<string>();
  const roomTypes = useQuery(orpc.roomType.list.queryOptions({ input: {} }));
  const types = roomTypes.data?.items ?? [];
  const typeOfDefault = types.find((type) => type.id === defaults.roomTypeId);

  const propertyId =
    room?.propertyId ?? chosen ?? defaults.propertyId ?? typeOfDefault?.propertyId ?? property?.id;

  const shown = types.filter((type) => type.propertyId === propertyId);
  const preferred = room?.roomTypeId ?? defaults.roomTypeId;

  return (
    <>
      {room ? (
        <PropertyName id={room.propertyId} />
      ) : (
        <PropertyRow
          key={roomTypes.isPending ? 'loading' : 'loaded'}
          value={propertyId}
          onChange={setChosen}
        />
      )}
      <RowSelect
        key={`${propertyId ?? ''}-${shown.length}`}
        label={t('Room type')}
        icon={FIELD_ICONS.roomType}
        name="roomTypeId"
        required
        options={shown.map((type) => type.id)}
        names={Object.fromEntries(shown.map((type) => [type.id, type.name]))}
        defaultValue={shown.find((type) => type.id === preferred)?.id ?? shown[0]?.id}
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

const Fields = ({ room }: { room?: Room }) => {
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
      <RowTextarea
        label={t('Notes')}
        icon={FIELD_ICONS.note}
        name="notes"
        rows={3}
        defaultValue={room?.notes}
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
    if (room) update.mutate({ id: room.id, ...fieldsOf(form) });
    else create.mutate({ propertyId: text(form, 'propertyId'), ...fieldsOf(form) });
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
      <Place room={room} defaults={defaults} />
      <Fields room={room} />
    </PanelForm>
  );
};
