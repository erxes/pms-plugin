import { footprintCorners, type Preset, presetOutline } from '@pms/api/outline';
import { IconArmchair, IconPencil, IconPolygon, IconTrash, IconUsers } from '@tabler/icons-react';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { Button, buttonVariants, PanelFormRow, useConfirm } from 'erxes-ui';
import type { TRecordDraftProps, TRecordSlotProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import {
  DetailRow,
  DetailSection,
  Loaded,
  PanelForm,
  PanelTitle,
  RowInput,
  RowSelect,
  RowSwitch,
  RowTextarea,
} from '~/components/Panel.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useWorkplace } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { hallPath } from '@/restaurant/components/OutletHalls.tsx';
import { useOutlet } from '@/restaurant/hooks/useRestaurant.ts';
import type { Floor } from '@/restaurant/types.ts';
import { parseTables } from '@/restaurant/utils/tables.ts';
import { Fixtures } from './Fixtures.tsx';
import { Translations } from '~/components/Translations.tsx';
import { NamedTranslations } from '@pms/api/languages';
import { PresetToggle, usePresetNames } from './PresetToggle.tsx';
import { boundsOf } from './geometry.ts';
import { Room } from './Room.tsx';
import { TableLabel, TableOutline } from './TableShapes.tsx';

/** A new hall's plan, in grid squares; its floor plan resizes it. */
const NEW_PLAN = { width: 40, depth: 24 };

const useFloor = (id: string) => useQuery(orpc.outlet.hall.queryOptions({ input: { id } }));

export const HallTitle = ({ contentId }: TRecordSlotProps) => {
  const floor = useFloor(contentId);

  return (
    <PanelTitle loading={floor.isPending} error={floor.error}>
      {floor.data?.name}
    </PanelTitle>
  );
};

/** The hall as drawn: walls, fixtures and tables, to know it at a glance. */
export const FloorPreview = ({ floor }: { floor: Floor }) => {
  const { t } = useTranslation('pms');

  const view = boundsOf(
    [...floor.outline, ...floor.tables.flatMap((table) => footprintCorners(table))],
    1,
  );

  return (
    <Room
      outline={floor.outline}
      view={view}
      label={t('floor-of', 'Floor plan of {{hall}}', { hall: floor.name })}
    >
      <Fixtures fixtures={floor.fixtures} />
      {floor.tables.map((table) => (
        <g key={table.id} className="pointer-events-none">
          <TableOutline table={table} className="fill-card stroke-muted-foreground" />
          <TableLabel table={table} label={table.name} />
        </g>
      ))}
    </Room>
  );
};

/** Turning a hall off takes its tables off the floor and stops their QR codes, so it asks. */
const RemoveHall = ({ floor }: { floor: Floor }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const remove = useMutation(orpc.outlet.removeHall.mutationOptions(useAfterChange()));

  return (
    <Button
      variant="outline"
      tone="destructive"
      disabled={remove.isPending}
      onClick={() =>
        void confirm({
          message: t('remove-hall-confirm', 'Remove {{name}} and its tables?', {
            name: floor.name,
          }),
          options: {
            description: t(
              'remove-hall-hint',
              'The printed QR codes of its {{count}} tables stop working. Past checks keep their table names.',
              { count: floor.tables.length },
            ),
            okLabel: t('Remove'),
            variants: { ok: 'destructive' },
          },
        }).then(() => remove.mutate({ id: floor.id }))
      }
    >
      <IconTrash />
      {t('Remove')}
    </Button>
  );
};

/** Its name and whether guests book it whole, saved without opening the floor plan. */
const HallFields = ({ floor }: { floor: Floor }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const update = useMutation(orpc.outlet.updateHall.mutationOptions(useAfterChange()));

  return (
    <PanelForm
      save={(form) =>
        update.mutate({
          id: floor.id,
          name: text(form, 'name'),
          bookable: checked(form, 'bookable'),
        })
      }
      pending={update.isPending}
      error={update.error}
      readOnly={!can('pms.hall.manage')}
    >
      <RowInput
        label={t('Name')}
        icon={FIELD_ICONS.name}
        name="name"
        required
        maxLength={100}
        defaultValue={floor.name}
      />
      <RowSwitch
        label={t('Whole room')}
        icon={FIELD_ICONS.status}
        name="bookable"
        hint={t('hall-bookable', 'Guests book it whole (VIP or private room)')}
        defaultChecked={floor.bookable}
      />
    </PanelForm>
  );
};

const Shown = ({ floor }: { floor: Floor }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const outlet = useOutlet(floor.outletId);

  return (
    <>
      <DetailSection title={t('Floor plan')}>
        <Link
          to={hallPath(floor.id)}
          aria-label={t('edit-floor-of', 'Edit the floor plan of {{hall}}', { hall: floor.name })}
          className="block h-44 rounded-md border bg-muted/30 p-2"
        >
          <FloorPreview floor={floor} />
        </Link>
        <DetailRow label={t('Outlet')} icon={FIELD_ICONS.property}>
          {outlet.data?.name}
        </DetailRow>
        <DetailRow label={t('Tables')} icon={IconArmchair}>
          {floor.tables.length}
        </DetailRow>
        <DetailRow label={t('Seats')} icon={IconUsers}>
          {floor.tables.reduce((sum, table) => sum + table.seats, 0)}
        </DetailRow>
        <div className="flex flex-wrap gap-2 pt-2">
          <Link to={hallPath(floor.id)} className={buttonVariants({ variant: 'default' })}>
            <IconPencil />
            {t('edit-floor', 'Edit floor plan')}
          </Link>
          {can('pms.hall.manage') && <RemoveHall floor={floor} />}
        </div>
      </DetailSection>
      <HallFields key={`${floor.name}:${String(floor.bookable)}`} floor={floor} />
    </>
  );
};

/** The Detail tab: the hall as drawn, what stands in it, and the way to its floor plan. */
export const HallDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useFloor(contentId)}>
    {(floor) => (
      <>
        <RecordNotes subject={{ type: 'outlet_hall', id: contentId }} />
        <Shown floor={floor} />
      </>
    )}
  </Loaded>
);

const Defaults = z.object({ outletId: z.string().optional() });

/**
 * A new hall in core's side panel: its outlet, name and the room's shape to start from, and the
 * tables to put on its floor. Its floor plan draws the rest.
 */
export const HallNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const names = usePresetNames();
  const workplace = useWorkplace();
  const { propertyId } = workplace;
  const [preset, setPreset] = useState<Preset>('rectangle');

  const outlets = useQuery(
    orpc.outlet.list.queryOptions({
      input: propertyId ? { propertyId, active: true } : skipToken,
    }),
  );

  const add = useMutation(orpc.outlet.addHall.mutationOptions(useAfterChange()));
  const addTables = useMutation(orpc.outlet.addTables.mutationOptions(useAfterChange()));
  const all = outlets.data ?? [];

  const save = async (form: FormData) => {
    const outletId = text(form, 'outletId');

    const hall = await add.mutateAsync({
      outletId,
      name: text(form, 'name'),
      ...NEW_PLAN,
      outline: presetOutline(preset, NEW_PLAN.width, NEW_PLAN.depth),
    });

    const tables = parseTables(text(form, 'tables'));

    if (tables.length) {
      await addTables.mutateAsync({
        outletId,
        hallId: hall.id,
        names: tables,
        seats: Number(text(form, 'seats')) || 4,
      });
    }

    onCreated(hall.id);
  };

  return (
    <PanelForm
      save={(form) => void save(form)}
      onCancel={onCancel}
      pending={add.isPending || addTables.isPending}
      error={add.error ?? addTables.error ?? outlets.error ?? workplace.error}
      submit={t('Add a hall')}
    >
      <RowSelect
        label={t('Outlet')}
        icon={FIELD_ICONS.property}
        name="outletId"
        required
        options={all.map((outlet) => outlet.id)}
        names={Object.fromEntries(all.map((outlet) => [outlet.id, outlet.name]))}
        defaultValue={Defaults.safeParse(defaults).data?.outletId ?? all[0]?.id}
        hint={
          outlets.data && !all.length
            ? t('no-outlets-hint-short', 'Add a restaurant or bar in Outlets first')
            : undefined
        }
        loading={outlets.isPending}
      />
      <RowInput label={t('Name')} icon={FIELD_ICONS.name} name="name" required maxLength={100} />
      <PanelFormRow label={t('room-shape', 'Room shape')} icon={IconPolygon} hint={names[preset]}>
        <PresetToggle value={preset} {...NEW_PLAN} onChange={setPreset} />
      </PanelFormRow>
      <RowTextarea
        label={t('Tables')}
        icon={IconArmchair}
        name="tables"
        rows={2}
        placeholder="1-12"
        hint={t('hall-tables-hint', '1-12 is tables 1 to 12, as squares you move on its plan.')}
      />
      <RowInput
        label={t('Seats')}
        icon={IconUsers}
        name="seats"
        type="number"
        min={1}
        max={100}
        defaultValue={4}
      />
    </PanelForm>
  );
};

/** Its text in Mongolian and English, for the hotel site. */
export const HallTranslationsTab = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const query = useFloor(contentId);
  const update = useMutation(orpc.outlet.updateHall.mutationOptions(useAfterChange()));

  return (
    <Loaded query={query}>
      {(floor) => (
        <Translations
          key={floor.updatedAt.toString()}
          value={floor.translations}
          fields={['name']}
          schema={NamedTranslations}
          save={
            can('pms.hall.manage')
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
