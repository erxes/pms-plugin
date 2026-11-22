import { useInfiniteQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { orpc } from '~/orpc.ts';
import {
  column,
  CursorTable,
  moreColumn,
  NameCell,
  StatusCell,
  TextCell,
} from '~/components/RecordList.tsx';
import type { Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';
import { propertyOverviewPath } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';

type PropertyListed = Outputs['property']['list']['items'][number];

const useColumns = (): RecordTableColumnDef<PropertyListed>[] => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const navigate = useNavigate();

  return [
    moreColumn<PropertyListed>((id) => void navigate(RECORDS.property.path(id))),
    column<PropertyListed>('name', t('Property'), FIELD_ICONS.name, 220, (row) => (
      <NameCell
        onOpen={() =>
          void navigate(
            row.status === 'active' ? propertyOverviewPath(row.id) : RECORDS.property.path(row.id),
          )
        }
      >
        {row.name}
      </NameCell>
    )),
    column<PropertyListed>('code', t('Code'), FIELD_ICONS.code, 110, (row) => (
      <TextCell>{row.code}</TextCell>
    )),
    column<PropertyListed>('type', t('Type'), FIELD_ICONS.type, 150, (row) => (
      <TextCell>{valueName(row.type)}</TextCell>
    )),
    column<PropertyListed>('city', t('City'), FIELD_ICONS.address, 140, (row) => (
      <TextCell>{row.city}</TextCell>
    )),
    column<PropertyListed>('rooms', t('Sellable rooms'), FIELD_ICONS.room, 140, (row) => (
      <TextCell align="end">{`${row.sellableRooms} / ${row.rooms}`}</TextCell>
    )),
    column<PropertyListed>('status', t('Status'), FIELD_ICONS.status, 120, (row) => (
      <StatusCell status={row.status} />
    )),
  ];
};

export const PropertyList = () => {
  const { t } = useTranslation('pms');

  const properties = useInfiniteQuery(
    orpc.property.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ limit: 50, cursor }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = properties.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <CursorTable
      columns={useColumns()}
      rows={rows}
      loading={properties.isPending}
      error={properties.error}
      hasNextPage={properties.hasNextPage}
      fetchNextPage={() => void properties.fetchNextPage()}
      tableId="pms_properties"
      empty={{
        title: t('first-property', 'Add your property first'),
        hint: t('no-property-hint', 'Rooms, prices and reservations belong to a property.'),
      }}
    />
  );
};
