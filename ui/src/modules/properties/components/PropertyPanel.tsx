import { useNavigate } from 'react-router-dom';
import { propertySearch } from '~/lib/property.tsx';
import { RecordDescription } from '~/components/RecordDescription.tsx';
import { IconArchive, IconRestore, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  type TRecordDraftProps,
  type TRecordSlotProps,
  usePanelExpanded,
  useConfirm,
  useRecordPanel,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ActionsMenu } from '~/components/Actions.tsx';
import { Loaded, PanelTitle } from '~/components/Panel.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { AddRow, RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { PropertyForm } from './form/PropertyForm.tsx';
import { PROPERTY_TYPES } from '@/properties/utils/propertyValues.ts';
import { stringOf } from '~/lib/form.ts';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { TabBody } from '~/components/TabBody.tsx';
import { Translations } from '~/components/Translations.tsx';
import { PropertyTranslations } from '@pms/api/languages';

const useOne = (id: string) => useQuery(orpc.property.get.queryOptions({ input: { id } }));

export const PropertyTitle = ({ contentId }: TRecordSlotProps) => {
  const property = useOne(contentId);

  return (
    <PanelTitle
      loading={property.isPending}
      error={property.error}
      status={property.data?.status === 'archived' ? 'archived' : undefined}
    >
      {property.data?.name}
    </PanelTitle>
  );
};

export const PropertyActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const property = useOne(contentId);
  const panel = useRecordPanel();
  const archive = useMutation(orpc.property.setArchived.mutationOptions(useAfterChange()));

  const remove = useMutation(
    orpc.property.remove.mutationOptions(useAfterChange(() => panel?.dismiss())),
  );

  const name = property.data?.name ?? '';
  const archived = property.data?.status === 'archived';

  if (!property.data || !can('pms.property.manage')) return null;

  return (
    <ActionsMenu
      label={t('Property actions')}
      actions={[
        {
          label: t('Archive'),
          icon: IconArchive,
          hidden: archived,
          destructive: true,
          onClick: () =>
            void confirm({
              message: t('archive-property', 'Archive {{name}}? It takes no new reservations.', {
                name,
              }),
              options: confirmLabels,
            }).then(() => archive.mutate({ id: contentId, archived: true })),
        },
        {
          label: t('Restore'),
          icon: IconRestore,
          hidden: !archived,
          onClick: () => archive.mutate({ id: contentId, archived: false }),
        },
        {
          label: t('Delete'),
          icon: IconTrash,
          destructive: true,
          onClick: () =>
            void confirm({
              message: t(
                'delete-property',
                'Delete {{name}} with its rooms, rates and services? This cannot be undone. A property with reservations is archived instead.',
                { name },
              ),
              options: confirmLabels,
            }).then(() => remove.mutate({ id: contentId })),
        },
      ]}
    />
  );
};

export const PropertyDetail = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const expanded = usePanelExpanded();

  return (
    <Loaded query={useOne(contentId)}>
      {(property) => (
        <>
          <RecordNotes subject={{ type: 'property', id: property.id }} propertyId={property.id} />
          <PropertyForm
            key={property.updatedAt.toString()}
            property={property}
            hideDescription={expanded}
            readOnly={!can('pms.property.manage')}
          />
        </>
      )}
    </Loaded>
  );
};

export const PropertyNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const navigate = useNavigate();
  const { can } = useAccess();

  return (
    <PropertyForm
      initial={{
        name: stringOf(defaults.name),
        type: PROPERTY_TYPES.find((type) => type === defaults.type),
      }}
      onSaved={(property) => {
        if (defaults.firstProperty === true && can(['pms.property.view', 'pms.reservation.view'])) {
          void navigate('/pms/calendar' + propertySearch(property.id));
        } else {
          onCreated(property.id);
        }
      }}
      onCancel={onCancel}
    />
  );
};

export const PropertyRoomTypes = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  const roomTypes = useQuery(orpc.roomType.list.queryOptions({ input: { propertyId: contentId } }));

  const items = roomTypes.data?.items ?? [];

  return (
    <TabBody>
      <RecordRows
        loading={roomTypes.isPending}
        error={roomTypes.error}
        empty={!items.length && t('No room types yet')}
        icon={FIELD_ICONS.roomType}
        hint={t(
          'no-room-types-hint',
          'A room type is what guests book: its beds, size and how many it sleeps.',
        )}
      >
        {items.map((roomType) => (
          <RecordRow
            key={roomType.id}
            contentType={RECORDS.roomType.type}
            contentId={roomType.id}
            name={roomType.name}
            amount={t('sellable-rooms', '{{count}} rooms', { count: roomType.rooms })}
            status={<StatusBadge status={roomType.status} />}
            date={roomType.bedConfiguration}
          />
        ))}
      </RecordRows>
      {can('pms.property.manage') && (
        <AddRow recordType={RECORDS.roomType.type} defaults={{ propertyId: contentId }}>
          {t('New room type')}
        </AddRow>
      )}
    </TabBody>
  );
};

export const PropertyDescription = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const query = useOne(contentId);
  const update = useMutation(orpc.property.update.mutationOptions(useAfterChange()));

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
export const PropertyTranslationsTab = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const query = useOne(contentId);
  const update = useMutation(orpc.property.update.mutationOptions(useAfterChange()));

  return (
    <Loaded query={query}>
      {(record) => (
        <Translations
          key={record.updatedAt.toString()}
          value={record.translations}
          fields={['name', 'description', 'policies']}
          schema={PropertyTranslations}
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
