import { RecordDescription } from '~/components/RecordDescription.tsx';
import { useMutation, useQuery } from '@tanstack/react-query';
import { IconTrash } from '@tabler/icons-react';
import { PanelSection, useConfirm, usePanelExpanded, useRecordPanel } from 'erxes-ui';
import type { TRecordDraftProps, TRecordSlotProps } from 'erxes-ui';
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
import { ActionsMenu } from '~/components/Actions.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { stringOf, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { PropertyInput } from '@/rooms/Pickers.tsx';
import type { RoomType } from '@/properties/types/roomType.ts';
import { ROOM_TYPE_STATUSES } from '@/properties/constants/roomTypes.ts';
import { fieldsOf } from '@/properties/utils/roomTypeFields.ts';
import { RoomTypeBulkForm } from './RoomTypeBulkForm.tsx';
import { RoomTypePhotos } from './RoomTypePhotos.tsx';
import { Translations } from '~/components/Translations.tsx';
import { RoomTypeTranslations } from '@pms/api/languages';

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

  return (
    <>
      <RowsNameCode name={roomType?.name} code={roomType?.code} />
      {!roomType && <PropertyInput value={propertyId} />}
      <RowInput
        label={t('Beds')}
        icon={FIELD_ICONS.room}
        name="bedConfiguration"
        defaultValue={roomType?.bedConfiguration}
      />
      <RowInput
        label={t('Size')}
        icon={FIELD_ICONS.size}
        hint={t('room-size-hint', 'Floor area, in whole square metres')}
        name="sizeSqm"
        type="number"
        min={1}
        max={10000}
        step={1}
        unit="m²"
        defaultValue={roomType?.sizeSqm ?? undefined}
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

/** Deletes a never-used room type, or makes one with bookings inactive. */
export const RoomTypeActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation();
  const { can } = useAccess();
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const panel = useRecordPanel();
  const roomType = useOne(contentId);

  const remove = useMutation(
    orpc.roomType.remove.mutationOptions(useAfterChange(() => panel?.dismiss())),
  );

  return (
    <ActionsMenu
      label={t('Room type actions')}
      actions={[
        {
          label: t('Delete'),
          icon: IconTrash,
          hidden: !can('pms.property.manage'),
          destructive: true,
          onClick: () =>
            void confirm({
              message: t(
                'delete-room-type',
                'Delete {{name}}? A room type with bookings is made inactive instead: it stops selling and its bookings stay.',
                { name: roomType.data?.name ?? '' },
              ),
              options: confirmLabels,
            }).then(() => remove.mutate({ id: contentId })),
        },
      ]}
    />
  );
};

export const RoomTypeDetail = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const expanded = usePanelExpanded();

  return (
    <Loaded query={useOne(contentId)}>
      {(roomType) => (
        <>
          {roomType.productId && <RoomTypePhotos productId={roomType.productId} />}
          <RoomTypeForm
            key={roomType.updatedAt.toString()}
            roomType={roomType}
            hideDescription={expanded}
            readOnly={!can('pms.property.manage')}
          />
        </>
      )}
    </Loaded>
  );
};

export const RoomTypeNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) =>
  defaults.bulk === true ? (
    <RoomTypeBulkForm initialPropertyId={stringOf(defaults.propertyId)} onClose={onCancel} />
  ) : (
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

/** Its text in Mongolian and English, for the hotel site. */
export const RoomTypeTranslationsTab = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const query = useOne(contentId);
  const update = useMutation(orpc.roomType.update.mutationOptions(useAfterChange()));

  return (
    <Loaded query={query}>
      {(record) => (
        <Translations
          key={record.updatedAt.toString()}
          value={record.translations}
          fields={['name', 'description', 'bedConfiguration', 'amenities']}
          schema={RoomTypeTranslations}
          save={
            can('pms.property.manage')
              ? (translations, onSuccess) =>
                  update.mutate({ id: contentId, translations }, { onSuccess })
              : undefined
          }
          pending={update.isPending}
          error={update.error}
        />
      )}
    </Loaded>
  );
};
