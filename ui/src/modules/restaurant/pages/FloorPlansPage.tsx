import {
  IconArmchair,
  IconLayoutBoard,
  IconLayoutGrid,
  IconPencil,
  IconUsers,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  buttonVariants,
  Card,
  DisplayMenu,
  RecordTableInlineCell,
  Skeleton,
  useListDisplay,
  useOpenRecord,
} from 'erxes-ui';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AddButton, ListPage } from '~/components/ListPage.tsx';
import { ErrorText, PageBody } from '~/components/Page.tsx';
import { column, CursorTable, moreColumn, NameCell, TextCell } from '~/components/RecordList.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { FloorPreview } from '@/restaurant/components/floor/HallPanel.tsx';
import { RoomThumbnail } from '@/restaurant/components/floor/Room.tsx';
import { hallPath } from '@/restaurant/components/OutletHalls.tsx';
import type { Hall } from '@/restaurant/types.ts';

const TYPE = RECORDS.hall.type;
const LIST = 'pms-halls';

/** Each hall drawn small, or the halls as a table. */
const useDisplays = () => {
  const { t } = useTranslation('pms');

  return [{ key: 'cards', label: t('Cards'), icon: IconLayoutGrid }, 'table'] as const;
};

const useFields = (propertyId?: string): TListFilterField[] => {
  const { t } = useTranslation('pms');

  const outlets = useQuery(
    orpc.outlet.list.queryOptions({
      input: { propertyId: propertyId ?? '' },
      enabled: Boolean(propertyId),
    }),
  );

  return [
    { path: 'subject.name', label: t('Name'), type: 'text', icon: FIELD_ICONS.name },
    {
      path: 'subject.outletId',
      label: t('Outlet'),
      type: 'select',
      options: (outlets.data ?? []).map((one) => ({ value: one.id, label: one.name })),
      icon: FIELD_ICONS.property,
    },
    { path: 'subject.bookable', label: t('Whole room'), type: 'boolean', icon: FIELD_ICONS.status },
  ];
};

const EditCell = ({ hall }: { hall: Hall }) => {
  const { t } = useTranslation('pms');

  return (
    <RecordTableInlineCell>
      <Link
        to={hallPath(hall.id)}
        className={buttonVariants({ variant: 'ghost', size: 'sm' })}
        aria-label={t('edit-floor-of', 'Edit the floor plan of {{hall}}', { hall: hall.name })}
      >
        <IconPencil />
        {t('Floor plan')}
      </Link>
    </RecordTableInlineCell>
  );
};

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<Hall>[] => {
  const { t } = useTranslation('pms');

  return [
    moreColumn<Hall>(onOpen),
    column<Hall>('name', t('Name'), FIELD_ICONS.name, 220, (hall) => (
      <NameCell onOpen={() => onOpen(hall.id)}>{hall.name}</NameCell>
    )),
    column<Hall>('outlet', t('Outlet'), FIELD_ICONS.property, 160, (hall) => (
      <TextCell>{hall.outletName}</TextCell>
    )),
    column<Hall>('shape', t('room-shape', 'Room shape'), IconLayoutBoard, 110, (hall) => (
      <RecordTableInlineCell>
        <RoomThumbnail outline={hall.outline} className="h-5 w-8" />
      </RecordTableInlineCell>
    )),
    column<Hall>('tables', t('Tables'), IconArmchair, 100, (hall) => (
      <TextCell align="end">{hall.tables}</TextCell>
    )),
    column<Hall>('seats', t('Seats'), IconUsers, 100, (hall) => (
      <TextCell align="end">{hall.seats}</TextCell>
    )),
    column<Hall>('bookable', t('Whole room'), FIELD_ICONS.status, 130, (hall) => (
      <TextCell>{hall.bookable ? t('Yes') : t('No')}</TextCell>
    )),
    column<Hall>('plan', t('Floor plan'), IconPencil, 150, (hall) => <EditCell hall={hall} />),
  ];
};

/** One hall's card: its plan drawn small, which opens the editor, and its name, which opens it. */
const HallCard = ({ hall, onOpen }: { hall: Hall; onOpen: () => void }) => {
  const { t } = useTranslation('pms');
  const floor = useQuery(orpc.outlet.hall.queryOptions({ input: { id: hall.id } }));

  return (
    <Card className="overflow-hidden">
      <Link
        to={hallPath(hall.id)}
        aria-label={t('edit-floor-of', 'Edit the floor plan of {{hall}}', { hall: hall.name })}
        className="block h-32 border-b bg-muted/30 p-1.5"
      >
        {floor.data ? <FloorPreview floor={floor.data} /> : <Skeleton className="size-full" />}
      </Link>
      <button type="button" onClick={onOpen} className="flex w-full flex-col px-3 py-2 text-left">
        <span className="truncate text-sm font-medium">{hall.name}</span>
        <span className="truncate text-xs text-muted-foreground">
          {`${hall.outletName} · ${t('{{count}} tables', { count: hall.tables })} · ${t('{{count}} seats', { count: hall.seats })}`}
        </span>
      </button>
    </Card>
  );
};

const Cards = ({ halls, onOpen }: { halls: Hall[]; onOpen: (id: string) => void }) => (
  <PageBody width="full" className="min-h-0 flex-1 overflow-y-auto">
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
      {halls.map((hall) => (
        <HallCard key={hall.id} hall={hall} onOpen={() => onOpen(hall.id)} />
      ))}
    </div>
  </PageBody>
);

/** Settings › Floor plans: every outlet's halls, as cards with their plan drawn or as a table. */
export const FloorPlansPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const { filters, ready, scopeError } = usePropertyListParams();
  const displays = useDisplays();
  const [display] = useListDisplay(LIST, displays);
  const onOpen = (id: string) => open({ contentType: TYPE, contentId: id });

  const halls = useQuery(orpc.outlet.halls.queryOptions({ input: filters, enabled: ready }));
  const rows = halls.data ?? [];
  const columns = useColumns(onOpen);

  const empty = {
    title: t('no-halls', 'No halls yet'),
    hint: t('no-halls-add', 'Add a hall, then draw its walls and tables.'),
  };

  return (
    <ListPage
      icon={IconLayoutBoard}
      title={t('Floor plans')}
      allLabel={t('All halls')}
      recordType={TYPE}
      id={LIST}
      fields={useFields(filters.propertyId)}
      count={halls.data ? rows.length : undefined}
      display={<DisplayMenu list={LIST} displays={displays} />}
      action={can('pms.hall.manage') && <AddButton recordType={TYPE}>{t('Add a hall')}</AddButton>}
    >
      {display === 'cards' && rows.length > 0 ? (
        <Cards halls={rows} onOpen={onOpen} />
      ) : (
        <>
          <ErrorText error={scopeError} />
          <CursorTable
            tableId="pms_halls"
            columns={columns}
            rows={rows}
            loading={halls.isPending}
            error={scopeError ?? halls.error}
            records={t('records-halls', 'halls')}
            empty={empty}
          />
        </>
      )}
    </ListPage>
  );
};
