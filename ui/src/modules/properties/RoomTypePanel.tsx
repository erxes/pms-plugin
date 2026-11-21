import { RecordDescription } from '~/components/RecordDescription.tsx';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  PanelSection,
  type TRecordDraftProps,
  type TRecordSlotProps,
  usePanelExpanded,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import {
  Loaded,
  PanelForm,
  PanelTitle,
  RowInput,
  RowSelect,
  RowTextarea,
} from '~/components/Panel.tsx';
import { RowsNameCode } from '~/components/NameCode.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { int, list, stringOf, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { PropertyRow } from '@/rooms/Pickers.tsx';

type RoomType = Outputs['roomType']['get'];

export const ROOM_TYPE_STATUSES = ['active', 'inactive'] as const satisfies RoomType['status'][];

const fieldsOf = (form: FormData) => ({
  code: text(form, 'code'),
  name: text(form, 'name'),
  description: form.has('description') ? text(form, 'description') : undefined,
  baseOccupancy: int(form, 'baseOccupancy'),
  maxAdults: int(form, 'maxAdults'),
  maxChildren: int(form, 'maxChildren'),
  maxOccupancy: int(form, 'maxOccupancy'),
  bedConfiguration: text(form, 'bedConfiguration'),
  amenities: list(form, 'amenities'),
  status: ROOM_TYPE_STATUSES.find((status) => status === text(form, 'status')) ?? 'active',
});

const Occupancy = ({ roomType }: { roomType?: RoomType }) => {
  const { t } = useTranslation('pms');
  const people = { icon: FIELD_ICONS.occupancy, type: 'number', max: 50, required: true };

  return (
    <PanelSection title={t('Occupancy')} nested>
      <RowInput
        {...people}
        label={t('Base guests')}
        hint={t('base-guests-hint', 'Guests the room price covers')}
        name="baseOccupancy"
        min={1}
        defaultValue={roomType?.baseOccupancy ?? 2}
      />
      <RowInput
        {...people}
        label={t('Max guests')}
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

const Details = ({
  roomType,
  propertyId,
  hideDescription,
}: {
  roomType?: RoomType;
  propertyId?: string;
  hideDescription?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { property } = useProperty();

  return (
    <>
      <RowsNameCode name={roomType?.name} code={roomType?.code} />
      {!roomType && <PropertyRow value={propertyId ?? property?.id} />}
      <RowInput
        label={t('Beds')}
        icon={FIELD_ICONS.room}
        name="bedConfiguration"
        defaultValue={roomType?.bedConfiguration}
      />
      {roomType && (
        <RowSelect
          label={t('Status')}
          icon={FIELD_ICONS.status}
          name="status"
          options={ROOM_TYPE_STATUSES}
          defaultValue={roomType?.status ?? 'active'}
        />
      )}
      <RowInput
        label={t('Amenities')}
        icon={FIELD_ICONS.amenities}
        name="amenities"
        hint={t('comma-separated', 'Separate with commas')}
        defaultValue={roomType?.amenities.join(', ')}
      />
      {!hideDescription && (
        <RowTextarea
          label={t('Description')}
          icon={FIELD_ICONS.description}
          name="description"
          rows={2}
          defaultValue={roomType?.description}
        />
      )}
    </>
  );
};

const RoomTypeForm = ({
  roomType,
  propertyId,
  readOnly,
  onSaved,
  onCancel,
  hideDescription,
}: {
  roomType?: RoomType;
  propertyId?: string;
  readOnly?: boolean;
  onSaved?: (roomType: RoomType) => void;
  onCancel?: () => void;
  hideDescription?: boolean;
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
      next={
        roomType
          ? undefined
          : t('room-type-next', 'Next: add its rooms and give it prices in a rate plan.')
      }
    >
      <Details roomType={roomType} propertyId={propertyId} hideDescription={hideDescription} />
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
  const expanded = usePanelExpanded();

  return (
    <Loaded query={useOne(contentId)}>
      {(roomType) => (
        <RoomTypeForm
          key={roomType.updatedAt.toString()}
          roomType={roomType}
          hideDescription={expanded}
          readOnly={!can('pms.property.manage')}
        />
      )}
    </Loaded>
  );
};

export const RoomTypeNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => (
  <RoomTypeForm
    propertyId={stringOf(defaults.propertyId)}
    onSaved={(roomType) => onCreated(roomType.id)}
    onCancel={onCancel}
  />
);

export const RoomTypeDescription = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const query = useOne(contentId);
  const update = useMutation(orpc.roomType.update.mutationOptions(useAfterChange()));

  return (
    <Loaded query={query}>
      {(record) => (
        <RecordDescription
          key={record.updatedAt.toString()}
          value={record.description}
          save={
            can('pms.property.manage')
              ? (description, onSuccess) =>
                  update.mutate({ id: contentId, description }, { onSuccess })
              : undefined
          }
          reset={update.reset}
          pending={update.isPending}
          error={update.error}
        />
      )}
    </Loaded>
  );
};
