import { IconBed } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  type RecordTableColumnDef,
  type TListFilterField,
  useListFilterParams,
  useOpenRecord,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { YesNo } from '~/components/Cells.tsx';
import { AddButton, ListPage } from '~/components/ListPage.tsx';
import {
  column,
  CursorTable,
  moreColumn,
  NameCell,
  StatusCell,
  TextCell,
} from '~/components/RecordList.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useOptions } from '~/lib/format.ts';
import { usePropertyField } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { ROOM_STATES } from './RoomForm.tsx';

type Listed = Outputs['room']['list']['items'][number];

const TYPE = RECORDS.room.type;

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');
  const options = useOptions();
  const roomTypes = useQuery(orpc.roomType.list.queryOptions({ input: {} }));

  return [
    { path: 'subject.number', label: t('Number'), type: 'text', icon: FIELD_ICONS.number },
    usePropertyField(),
    {
      path: 'subject.roomTypeId',
      label: t('Room type'),
      type: 'select',
      icon: FIELD_ICONS.roomType,
      options: (roomTypes.data?.items ?? []).map((type) => ({
        value: type.id,
        label: `${type.propertyName} · ${type.name}`,
      })),
    },
    {
      path: 'subject.state',
      label: t('State'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: options(ROOM_STATES),
    },
    { path: 'subject.building', label: t('Building'), type: 'text', icon: FIELD_ICONS.address },
    { path: 'subject.floor', label: t('Floor'), type: 'text', icon: FIELD_ICONS.floor },
    { path: 'subject.sellable', label: t('Sellable'), type: 'boolean', icon: FIELD_ICONS.status },
  ];
};

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<Listed>[] => {
  const { t } = useTranslation('pms');

  return [
    moreColumn<Listed>(onOpen),
    column<Listed>('name', t('Room'), FIELD_ICONS.number, 140, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.number}</NameCell>
    )),
    column<Listed>('roomType', t('Room type'), FIELD_ICONS.roomType, 180, (row) => (
      <TextCell>{row.roomTypeName}</TextCell>
    )),
    column<Listed>('property', t('Property'), FIELD_ICONS.property, 200, (row) => (
      <TextCell>{row.propertyName}</TextCell>
    )),
    column<Listed>('building', t('Building'), FIELD_ICONS.address, 130, (row) => (
      <TextCell>{row.building}</TextCell>
    )),
    column<Listed>('floor', t('Floor'), FIELD_ICONS.floor, 100, (row) => (
      <TextCell>{row.floor}</TextCell>
    )),
    column<Listed>('state', t('State'), FIELD_ICONS.status, 150, (row) => (
      <StatusCell status={row.state} />
    )),
    column<Listed>('sellable', t('Sellable'), FIELD_ICONS.status, 100, (row) => (
      <TextCell>
        <YesNo value={row.sellable} />
      </TextCell>
    )),
  ];
};

export const RoomsPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const filters = useListFilterParams();
  const rooms = useQuery(orpc.room.list.queryOptions({ input: filters }));
  const rows = rooms.data?.items ?? [];

  return (
    <ListPage
      icon={IconBed}
      title={t('Rooms')}
      allLabel={t('All rooms')}
      recordType={TYPE}
      id="pms-rooms"
      fields={useFields()}
      count={rooms.data ? rows.length : undefined}
      capped={rooms.data?.capped}
      action={can('pms.room.manage') && <AddButton recordType={TYPE}>{t('New room')}</AddButton>}
    >
      <CursorTable
        tableId="pms_rooms"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={rooms.isPending}
        error={rooms.error}
        records={t('records-rooms', 'rooms')}
        empty={t('no-rooms', 'No rooms yet. Add the rooms guests stay in.')}
      />
    </ListPage>
  );
};
