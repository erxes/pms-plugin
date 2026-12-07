import { IconBedFlat } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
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
import type { RoomType } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useOptions } from '~/lib/format.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { RoomTypeRowActions } from '@/properties/components/RoomTypePanel.tsx';
import { ROOM_TYPE_STATUSES } from '@/properties/constants/roomTypes.ts';

const TYPE = RECORDS.roomType.type;

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');
  const options = useOptions();

  return [
    { path: 'subject.name', label: t('Name'), type: 'text', icon: FIELD_ICONS.name },
    { path: 'subject.code', label: t('Code'), type: 'text', icon: FIELD_ICONS.code },
    {
      path: 'subject.status',
      label: t('Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: options(ROOM_TYPE_STATUSES),
    },
    { path: 'subject.bedConfiguration', label: t('Beds'), type: 'text', icon: FIELD_ICONS.room },
    {
      path: 'subject.maxOccupancy',
      label: t('Max occupancy'),
      type: 'number',
      icon: FIELD_ICONS.occupancy,
    },
  ];
};

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<RoomType>[] => {
  const { t } = useTranslation('pms');

  return [
    moreColumn<RoomType>(onOpen, RoomTypeRowActions),
    column<RoomType>('name', t('Room type'), FIELD_ICONS.name, 200, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.name}</NameCell>
    )),
    column<RoomType>('code', t('Code'), FIELD_ICONS.code, 100, (row) => (
      <TextCell>{row.code}</TextCell>
    )),
    column<RoomType>('occupancy', t('Occupancy'), FIELD_ICONS.occupancy, 110, (row) => (
      <TextCell align="end">{`${row.baseOccupancy} / ${row.maxOccupancy}`}</TextCell>
    )),
    column<RoomType>('people', t('Adults / children'), FIELD_ICONS.guests, 150, (row) => (
      <TextCell align="end">{`${row.maxAdults} / ${row.maxChildren}`}</TextCell>
    )),
    column<RoomType>('beds', t('Beds'), FIELD_ICONS.room, 150, (row) => (
      <TextCell>{row.bedConfiguration}</TextCell>
    )),
    column<RoomType>('rooms', t('Sellable rooms'), FIELD_ICONS.room, 150, (row) => (
      <TextCell align="end">{row.rooms}</TextCell>
    )),
    column<RoomType>('status', t('Status'), FIELD_ICONS.status, 110, (row) => (
      <StatusCell status={row.status} />
    )),
  ];
};

export const RoomTypesPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const { filters, ready, scopeError } = usePropertyListParams();

  const roomTypes = useInfiniteQuery(
    orpc.roomType.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, limit: 50, cursor }),
      enabled: ready,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = roomTypes.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <ListPage
      icon={IconBedFlat}
      title={t('Room types')}
      allLabel={t('All room types')}
      recordType={TYPE}
      id="pms-room-types"
      fields={useFields()}
      count={totalOf(roomTypes.data)}
      action={
        can('pms.property.manage') && (
          <div className="flex flex-wrap justify-end gap-2">
            <AddButton
              recordType={TYPE}
              variant="outline"
              defaults={{ bulk: true, propertyId: ready ? filters.propertyId : undefined }}
            >
              {t('Add room types in bulk', 'Add room types in bulk')}
            </AddButton>
            <AddButton recordType={TYPE}>{t('New room type')}</AddButton>
          </div>
        )
      }
    >
      <CursorTable
        tableId="pms_room_types"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={roomTypes.isPending}
        error={scopeError ?? roomTypes.error}
        hasNextPage={roomTypes.hasNextPage}
        fetchNextPage={() => void roomTypes.fetchNextPage()}
        records={t('records-room-types', 'room types')}
        empty={{
          title: t('no-room-types', 'No room types yet'),
          hint: t(
            'no-room-types-hint',
            'A room type is what guests book: its beds, size and how many it sleeps.',
          ),
        }}
      />
    </ListPage>
  );
};
