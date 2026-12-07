import { IconBed } from '@tabler/icons-react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { RecordTable, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { YesNo } from '~/components/Cells.tsx';
import { AddButton, ListPage, totalOf } from '~/components/ListPage.tsx';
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
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { ROOM_STATES } from '@/rooms/constants/roomOptions.ts';
import { RoomRowActions } from '@/rooms/components/RoomPanel.tsx';
import { RoomsCommandBar } from '@/rooms/components/RoomsCommandBar.tsx';

type Listed = Outputs['room']['list']['items'][number];

const TYPE = RECORDS.room.type;

const useFields = (propertyId: string, enabled: boolean): TListFilterField[] => {
  const { t } = useTranslation('pms');
  const options = useOptions();
  const roomTypes = useQuery(orpc.roomType.list.queryOptions({ input: { propertyId }, enabled }));

  return [
    { path: 'subject.number', label: t('Number'), type: 'text', icon: FIELD_ICONS.number },
    {
      path: 'subject.roomTypeId',
      label: t('Room type'),
      type: 'select',
      icon: FIELD_ICONS.roomType,
      options: (roomTypes.data?.items ?? []).map((type) => ({
        value: type.id,
        label: type.name,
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
    { path: 'subject.archived', label: t('Archived'), type: 'boolean', icon: FIELD_ICONS.status },
  ];
};

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<Listed>[] => {
  const { t } = useTranslation('pms');

  return [
    RecordTable.checkboxColumnOf<Listed>(),
    moreColumn<Listed>(onOpen, RoomRowActions),
    column<Listed>('name', t('Room'), FIELD_ICONS.number, 140, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.number}</NameCell>
    )),
    column<Listed>('roomType', t('Room type'), FIELD_ICONS.roomType, 180, (row) => (
      <TextCell>{row.roomTypeName}</TextCell>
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
    column<Listed>('sellable', t('Sellable'), FIELD_ICONS.status, 150, (row) => (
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
  const { filters, ready, scopeError } = usePropertyListParams();

  const rooms = useInfiniteQuery(
    orpc.room.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, limit: 50, cursor }),
      enabled: ready,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = rooms.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <ListPage
      icon={IconBed}
      title={t('Rooms')}
      allLabel={t('All rooms')}
      recordType={TYPE}
      id="pms-rooms"
      fields={useFields(filters.propertyId, ready)}
      count={totalOf(rooms.data)}

      action={
        can('pms.room.manage') && (
          <div className="flex flex-wrap justify-end gap-2">
            <AddButton
              recordType={TYPE}
              variant="outline"
              defaults={{ bulk: true, propertyId: ready ? filters.propertyId : undefined }}
            >
              {t('Add rooms in bulk', 'Add rooms in bulk')}
            </AddButton>
            <AddButton recordType={TYPE}>{t('New room')}</AddButton>
          </div>
        )
      }
    >
      <CursorTable
        tableId="pms_rooms"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={rooms.isPending}
        error={scopeError ?? rooms.error}
        hasNextPage={rooms.hasNextPage}
        fetchNextPage={() => void rooms.fetchNextPage()}
        records={t('records-rooms', 'rooms')}
        empty={{
          title: t('no-rooms', 'No rooms yet'),
          hint: t('no-rooms-hint', 'Add the rooms guests stay in, each under its room type.'),
        }}
      >
        <RoomsCommandBar rows={rows} propertyId={filters.propertyId} />
      </CursorTable>
    </ListPage>
  );
};
