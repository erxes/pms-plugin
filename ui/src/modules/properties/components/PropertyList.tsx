import { useInfiniteQuery } from '@tanstack/react-query';
import { type RecordTableColumnDef, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import {
  PropertyOnboarding,
  type PropertySetupProps,
} from '@/properties/components/PropertyOnboarding.tsx';
import { useAccess } from '~/lib/access.tsx';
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
import { RECORDS } from '~/lib/records.ts';

type PropertyListed = Outputs['property']['list']['items'][number];

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<PropertyListed>[] => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();

  return [
    moreColumn<PropertyListed>(onOpen),
    column<PropertyListed>('name', t('Property'), FIELD_ICONS.name, 220, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.name}</NameCell>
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

/** The organisation's properties. A row opens the property in the side panel. */
export const PropertyList = (draft: PropertySetupProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();

  const properties = useInfiniteQuery(
    orpc.property.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ limit: 50, cursor }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = properties.data?.pages.flatMap((page) => page.items) ?? [];

  const columns = useColumns((id) => open({ contentType: RECORDS.property.type, contentId: id }));

  if (properties.isSuccess && rows.length === 0 && can('pms.property.manage')) {
    return <PropertyOnboarding {...draft} />;
  }

  return (
    <CursorTable
      columns={columns}
      rows={rows}
      loading={properties.isPending}
      error={properties.error}
      hasNextPage={properties.hasNextPage}
      fetchNextPage={() => void properties.fetchNextPage()}
      tableId="pms_properties"
      empty={{
        title: t('no-properties-yet', 'No properties yet'),
        hint: t('property-admin-hint', 'Ask a property manager to add the first property.'),
      }}
    />
  );
};
