import { useMutation, useQuery } from '@tanstack/react-query';
import { PanelSection, type TRecordDraftProps, type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import {
  Loaded,
  PanelForm,
  PanelTitle,
  RowInput,
  RowSelect,
  RowTextarea,
} from '../components/Panel.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Outputs } from '../lib/api.ts';
import { FIELD_ICONS } from '../lib/fieldIcons.ts';
import { int, list, text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { useProperty } from '../lib/property.tsx';
import { orpc } from '../orpc.ts';

type RoomType = Outputs['roomType']['get'];

export const ROOM_TYPE_STATUSES = ['active', 'inactive'] as const satisfies RoomType['status'][];

const fieldsOf = (form: FormData) => ({
  code: text(form, 'code'),
  name: text(form, 'name'),
  description: text(form, 'description'),
  baseOccupancy: int(form, 'baseOccupancy'),
  maxAdults: int(form, 'maxAdults'),
  maxChildren: int(form, 'maxChildren'),
  maxOccupancy: int(form, 'maxOccupancy'),
  bedConfiguration: text(form, 'bedConfiguration'),
  amenities: list(form, 'amenities'),
  status: ROOM_TYPE_STATUSES.find((status) => status === text(form, 'status')) ?? 'active',
});

const PropertyRow = ({ chosen }: { chosen?: string }) => {
  const { t } = useTranslation('pms');
  const { property, properties } = useProperty();

  return (
    <RowSelect
      key={property?.id}
      label={t('Property')}
      icon={FIELD_ICONS.property}
      name="propertyId"
      required
      options={properties.map((candidate) => candidate.id)}
      names={Object.fromEntries(properties.map((candidate) => [candidate.id, candidate.name]))}
      defaultValue={chosen ?? property?.id}
    />
  );
};

const Occupancy = ({ roomType }: { roomType?: RoomType }) => {
  const { t } = useTranslation('pms');
  const people = { icon: FIELD_ICONS.occupancy, type: 'number', max: 50, required: true };

  return (
    <PanelSection title={t('Occupancy')} nested>
      <RowInput
        {...people}
        label={t('Base occupancy')}
        name="baseOccupancy"
        min={1}
        defaultValue={roomType?.baseOccupancy ?? 2}
      />
      <RowInput
        {...people}
        label={t('Max occupancy')}
        name="maxOccupancy"
        min={1}
        defaultValue={roomType?.maxOccupancy ?? 2}
      />
      <RowInput
        {...people}
        label={t('Max adults')}
        name="maxAdults"
        min={1}
        defaultValue={roomType?.maxAdults ?? 2}
      />
      <RowInput
        {...people}
        label={t('Max children')}
        name="maxChildren"
        min={0}
        defaultValue={roomType?.maxChildren ?? 0}
      />
    </PanelSection>
  );
};

const Details = ({ roomType, propertyId }: { roomType?: RoomType; propertyId?: string }) => {
  const { t } = useTranslation('pms');

  return (
    <PanelSection title={t('Room type')} nested>
      <RowInput
        label={t('Name')}
        icon={FIELD_ICONS.name}
        name="name"
        required
        defaultValue={roomType?.name}
      />
      <RowInput
        label={t('Code')}
        icon={FIELD_ICONS.code}
        name="code"
        required
        defaultValue={roomType?.code}
      />
      {!roomType && <PropertyRow chosen={propertyId} />}
      <RowInput
        label={t('Beds')}
        icon={FIELD_ICONS.room}
        name="bedConfiguration"
        defaultValue={roomType?.bedConfiguration}
      />
      <RowSelect
        label={t('Status')}
        icon={FIELD_ICONS.status}
        name="status"
        options={ROOM_TYPE_STATUSES}
        defaultValue={roomType?.status ?? 'active'}
      />
      <RowInput
        label={t('Amenities')}
        icon={FIELD_ICONS.amenities}
        name="amenities"
        hint={t('comma-separated', 'Separate with commas')}
        defaultValue={roomType?.amenities.join(', ')}
      />
      <RowTextarea
        label={t('Description')}
        icon={FIELD_ICONS.description}
        name="description"
        rows={2}
        defaultValue={roomType?.description}
      />
    </PanelSection>
  );
};

const RoomTypeForm = ({
  roomType,
  propertyId,
  readOnly,
  onSaved,
  onCancel,
}: {
  roomType?: RoomType;
  propertyId?: string;
  readOnly?: boolean;
  onSaved?: (roomType: RoomType) => void;
  onCancel?: () => void;
}) => {
  const { t } = useTranslation('pms');
  const after = useAfterChange(onSaved);
  const create = useMutation(orpc.roomType.create.mutationOptions(after));
  const update = useMutation(orpc.roomType.update.mutationOptions(after));
  const { error, isPending } = roomType ? update : create;

  const save = (form: FormData) => {
    if (roomType) update.mutate({ id: roomType.id, ...fieldsOf(form) });
    else create.mutate({ propertyId: text(form, 'propertyId'), ...fieldsOf(form) });
  };

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={isPending}
      error={error}
      readOnly={readOnly}
      submit={roomType ? undefined : t('Create room type')}
    >
      <Details roomType={roomType} propertyId={propertyId} />
      <Occupancy roomType={roomType} />
    </PanelForm>
  );
};

const useOne = (id: string) => useQuery(orpc.roomType.get.queryOptions({ input: { id } }));

export const RoomTypeTitle = ({ contentId }: TRecordSlotProps) => {
  const roomType = useOne(contentId);

  return (
    <PanelTitle
      loading={roomType.isPending}
      error={roomType.error}
      status={roomType.data?.status === 'inactive' ? 'inactive' : undefined}
    >
      {roomType.data?.name}
    </PanelTitle>
  );
};

export const RoomTypeDetail = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();

  return (
    <Loaded query={useOne(contentId)}>
      {(roomType) => (
        <RoomTypeForm
          key={roomType.updatedAt.toString()}
          roomType={roomType}
          readOnly={!can('pms.property.manage')}
        />
      )}
    </Loaded>
  );
};

export const RoomTypeNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => (
  <RoomTypeForm
    propertyId={typeof defaults.propertyId === 'string' ? defaults.propertyId : undefined}
    onSaved={(roomType) => onCreated(roomType.id)}
    onCancel={onCancel}
  />
);
