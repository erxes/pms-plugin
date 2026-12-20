import { IconBuildingWarehouse } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Alert } from 'erxes-ui';
import type { TRecordDraftProps, TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import {
  Loaded,
  PanelForm,
  PanelTitle,
  RowInput,
  RowSwitch,
  RowTextarea,
} from '~/components/Panel.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { RowTime, timeOf } from '~/components/DateRows.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, text } from '~/lib/form.ts';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { Translations } from '~/components/Translations.tsx';
import { NamedTranslations } from '@pms/api/languages';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { useOutlet } from '@/restaurant/hooks/useRestaurant.ts';
import type { Outlet } from '@/restaurant/types.ts';
import { parseTables } from '@/restaurant/utils/tables.ts';
import { OutletStockRows, stockPlaceOf } from './OutletStockRows.tsx';

export { OutletMenu } from './OutletMenu.tsx';

export { OutletHalls } from './OutletHalls.tsx';

export const OutletTitle = ({ contentId }: TRecordSlotProps) => {
  const outlet = useOutlet(contentId);

  return (
    <PanelTitle
      loading={outlet.isPending}
      error={outlet.error}
      status={outlet.data && (outlet.data.active ? 'active' : 'inactive')}
    >
      {outlet.data?.name}
    </PanelTitle>
  );
};

/** One note a line: "No onion". */
const notesOf = (typed: string) =>
  typed
    .split(/[\n,]/u)
    .map((note) => note.trim())
    .filter(Boolean);

const QuickNotesRow = ({ outlet }: { outlet?: Outlet }) => {
  const { t } = useTranslation('pms');

  return (
    <RowTextarea
      label={t('Quick notes')}
      icon={FIELD_ICONS.note}
      name="quickNotes"
      rows={3}
      defaultValue={outlet?.quickNotes.join('\n')}
      placeholder={t('quick-notes-placeholder', 'No onion\nSpicy\nWell done')}
      hint={t('quick-notes-hint', 'One a line: waiters add them to a dish with a tap.')}
    />
  );
};

const OutletForm = ({ outlet }: { outlet: Outlet }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const update = useMutation(orpc.outlet.update.mutationOptions(useAfterSave()));

  return (
    <PanelForm
      save={(form) =>
        update.mutateAsync({
          id: outlet.id,
          name: text(form, 'name'),
          active: checked(form, 'active'),
          quickNotes: notesOf(text(form, 'quickNotes')),
          opensAt: timeOf(form, 'opensAt') ?? outlet.opensAt,
          closesAt: timeOf(form, 'closesAt') ?? outlet.closesAt,
          bookingMinutes: Number(text(form, 'bookingMinutes')) || outlet.bookingMinutes,
          ...stockPlaceOf(form),
        })
      }
      pending={update.isPending}
      error={update.error}
      readOnly={!can('pms.outlet.manage')}
    >
      <RowInput
        label={t('Name')}
        icon={FIELD_ICONS.name}
        name="name"
        required
        maxLength={200}
        defaultValue={outlet.name}
      />
      <QuickNotesRow outlet={outlet} />
      <RowTime
        label={t('Opens at')}
        icon={FIELD_ICONS.time}
        name="opensAt"
        required
        defaultValue={outlet.opensAt}
      />
      <RowTime
        label={t('Closes at')}
        icon={FIELD_ICONS.time}
        name="closesAt"
        required
        defaultValue={outlet.closesAt}
        hint={t('outlet-hours-hint', 'Tables are booked within these hours.')}
      />
      <RowInput
        label={t('Booking length')}
        icon={FIELD_ICONS.nights}
        name="bookingMinutes"
        type="number"
        min={15}
        max={720}
        step={15}
        unit={t('min')}
        defaultValue={outlet.bookingMinutes}
      />
      <OutletStockRows outlet={outlet} />
      <RowSwitch
        label={t('Active')}
        icon={FIELD_ICONS.status}
        name="active"
        hint={t('outlet-active-hint', 'Off: no new checks open here; its checks stay.')}
        defaultChecked={outlet.active}
      />
    </PanelForm>
  );
};

/** Goods are refused here until the outlet names its own branch or department. */
const WaitsForPlace = () => {
  const { t } = useTranslation('pms');

  return (
    <Alert>
      <IconBuildingWarehouse aria-hidden />
      <Alert.Title>
        {t('outlet-needs-place', 'Pick this outlet’s branch or department')}
      </Alert.Title>
      <Alert.Description>
        {t(
          'outlet-needs-place-hint',
          'Another outlet keeps its stock at a branch or department, so this one sells no goods until it names its own.',
        )}
      </Alert.Description>
    </Alert>
  );
};

export const OutletDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useOutlet(contentId)}>
    {(outlet) => (
      <>
        <RecordNotes subject={{ type: 'outlet', id: outlet.id }} propertyId={outlet.propertyId} />
        {outlet.needsPlace && <WaitsForPlace />}
        <OutletForm key={outlet.updatedAt.toString()} outlet={outlet} />
      </>
    )}
  </Loaded>
);

export const OutletNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const { property } = useProperty();

  const addTables = useMutation(orpc.outlet.addTables.mutationOptions());

  const create = useMutation(
    orpc.outlet.create.mutationOptions(useAfterSave((outlet) => onCreated(outlet.id))),
  );

  return (
    <PanelForm
      save={(form) => {
        const names = parseTables(text(form, 'tables'));

        if (property) {
          create.mutate(
            {
              propertyId: property.id,
              name: text(form, 'name'),
              quickNotes: notesOf(text(form, 'quickNotes')),
              ...stockPlaceOf(form),
            },
            {
              onSuccess: (outlet) => {
                if (names.length) {
                  addTables.mutate({ outletId: outlet.id, names, hallName: t('Main hall') });
                }
              },
            },
          );
        }
      }}
      onCancel={onCancel}
      pending={create.isPending || addTables.isPending}
      error={create.error ?? addTables.error}
      submit={t('New outlet')}
      next={t(
        'outlet-next',
        'Next, add its dishes and drinks on the Menu tab, and lay out its tables.',
      )}
    >
      <RowInput
        label={t('Name')}
        icon={FIELD_ICONS.name}
        name="name"
        required
        maxLength={200}
        hint={t('outlet-name-hint', 'Such as Restaurant, Lobby bar or Room service')}
      />
      <RowTextarea
        label={t('Tables')}
        icon={FIELD_ICONS.name}
        name="tables"
        rows={2}
        placeholder="1-12, 20"
        hint={t('outlet-tables-hint', 'Separate them with commas; 1-12 is tables 1 to 12.')}
      />
      <QuickNotesRow />
      <OutletStockRows />
    </PanelForm>
  );
};

/** Its text in Mongolian and English, for the hotel site. */
export const OutletTranslationsTab = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const query = useOutlet(contentId);
  const update = useMutation(orpc.outlet.update.mutationOptions(useAfterChange()));

  return (
    <Loaded query={query}>
      {(outlet) => (
        <Translations
          key={outlet.updatedAt.toString()}
          value={outlet.translations}
          fields={['name']}
          schema={NamedTranslations}
          save={
            can('pms.outlet.manage')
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
