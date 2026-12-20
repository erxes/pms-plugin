import { RecordDescription } from '~/components/RecordDescription.tsx';
import { useMutation, useQuery } from '@tanstack/react-query';
import { IconTrash } from '@tabler/icons-react';
import { StringArrayInput, useConfirm, usePanelExpanded, useRecordPanel } from 'erxes-ui';
import type { TRecordDraftProps, TRecordSlotProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loaded, PanelForm, PanelTitle } from '~/components/Panel.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { ActionsMenu } from '~/components/Actions.tsx';
import type { PanelAction } from '~/components/Actions.tsx';
import { RowActionItems } from '~/components/RecordList.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { stringOf, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { RoomType } from '@/properties/types/roomType.ts';
import { fieldsOf } from '@/properties/utils/roomTypeFields.ts';
import { OneOrMany } from '~/components/OneOrMany.tsx';
import { RoomTypeBulkForm } from './RoomTypeBulkForm.tsx';
import { RoomTypePhotos } from './RoomTypePhotos.tsx';
import { RoomTypeStart, useRoomTypeStart } from './RoomTypeStart.tsx';
import { Translations } from '~/components/Translations.tsx';
import { RoomTypeTranslations } from '@pms/api/languages';

import { Details, Occupancy } from './RoomTypeFields.tsx';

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
  const start = useRoomTypeStart(propertyId);

  const save = (form: FormData) => {
    if (roomType) {
      return update.mutateAsync({ id: roomType.id, ...fieldsOf(form) });
    }

    const opening = start.read(form);

    if (!opening) return;

    return create.mutateAsync({
      propertyId: text(form, 'propertyId'),
      ...fieldsOf(form),
      ...opening,
    });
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
          : t(
              'room-type-next',
              'Add rooms and a price now or later. Seasonal prices go in a rate plan.',
            )
      }
    >
      <Details roomType={roomType} propertyId={propertyId} hideDescription={hideDescription} />
      {!roomType && <RoomTypeStart start={start} disabled={isPending} />}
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
/** What the member may do to it, for its panel's menu and its row's menu. */
const useRoomTypeActions = (contentId: string): PanelAction[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const panel = useRecordPanel();
  const roomType = useOne(contentId);

  const remove = useMutation(
    orpc.roomType.remove.mutationOptions(useAfterChange(() => panel?.dismiss())),
  );

  return [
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
  ];
};

export const RoomTypeActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');

  return <ActionsMenu label={t('Room type actions')} actions={useRoomTypeActions(contentId)} />;
};

export const RoomTypeRowActions = ({ id }: { id: string }) => (
  <RowActionItems actions={useRoomTypeActions(id)} />
);

export const RoomTypeDetail = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const expanded = usePanelExpanded();

  return (
    <Loaded query={useOne(contentId)}>
      {(roomType) => (
        <>
          <RecordNotes
            subject={{ type: 'room_type', id: roomType.id }}
            propertyId={roomType.propertyId}
          />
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

export const RoomTypeNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const propertyId = stringOf(defaults.propertyId);

  return (
    <OneOrMany
      toMany={t('Add room types in bulk')}
      toOne={t('Add one room type')}
      many={<RoomTypeBulkForm initialPropertyId={propertyId} onClose={onCancel} />}
      one={
        <RoomTypeForm
          propertyId={propertyId}
          onSaved={(roomType) => onCreated(roomType.id)}
          onCancel={onCancel}
        />
      }
    />
  );
};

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
                  update.mutateAsync({ id: contentId, description }, { onSuccess })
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
              ? (translations) => update.mutateAsync({ id: contentId, translations })
              : undefined
          }
          pending={update.isPending}
          error={update.error}
        />
      )}
    </Loaded>
  );
};

const ChecklistEditor = ({ id, lines }: { id: string; lines: string[] }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [value, setValue] = useState(lines);
  const update = useMutation(orpc.roomType.update.mutationOptions(useAfterChange()));

  return (
    <PanelForm
      save={() => update.mutateAsync({ id, cleaningChecklist: value })}
      onCancel={() => setValue(lines)}
      pending={update.isPending}
      error={update.error}
      readOnly={!can('pms.property.manage')}
    >
      <p className="pb-2 text-sm text-muted-foreground">
        {t(
          'cleaning-checklist-hint',
          'Each new cleaning task for a room of this type starts with these steps, which the housekeeper ticks off on My rooms.',
        )}
      </p>
      <StringArrayInput
        id={`pms-checklist-${id}`}
        value={value}
        onValueChange={setValue}
        placeholder={t('Add a step and press Enter')}
      />
      <input type="hidden" name="cleaningChecklist" value={JSON.stringify(value)} />
    </PanelForm>
  );
};

/** The steps a housekeeper ticks off when cleaning a room of this type. */
export const RoomTypeChecklistTab = ({ contentId }: TRecordSlotProps) => {
  const query = useOne(contentId);

  return (
    <Loaded query={query}>
      {(record) => (
        <ChecklistEditor
          key={record.updatedAt.toString()}
          id={contentId}
          lines={record.cleaningChecklist}
        />
      )}
    </Loaded>
  );
};
