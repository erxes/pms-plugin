import { IconBuilding } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  type RecordTableColumnDef,
  type TListFilterField,
  useListFilterParams,
  useOpenRecord,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { AddButton, ListPage } from '../components/ListPage.tsx';
import {
  column,
  CursorTable,
  moreColumn,
  NameCell,
  StatusCell,
  TextCell,
} from '../components/RecordList.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Outputs } from '../lib/api.ts';
import { FIELD_ICONS } from '../lib/fieldIcons.ts';
import { label } from '../lib/format.ts';
import { RECORDS } from '../lib/records.ts';
import { orpc } from '../orpc.ts';
import { PROPERTY_STATUSES, PROPERTY_TYPES } from './PropertyForm.tsx';

type Listed = Outputs['property']['list']['items'][number];

const TYPE = RECORDS.property.type;

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');

  const options = (values: readonly string[]) =>
    values.map((value) => ({ value, label: t(label(value)) }));

  return [
    { path: 'subject.name', label: t('Name'), type: 'text', icon: FIELD_ICONS.name },
    { path: 'subject.code', label: t('Code'), type: 'text', icon: FIELD_ICONS.code },
    {
      path: 'subject.type',
      label: t('Type'),
      type: 'select',
      icon: FIELD_ICONS.type,
      options: options(PROPERTY_TYPES),
    },
    {
      path: 'subject.status',
      label: t('Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: options(PROPERTY_STATUSES),
    },
    { path: 'subject.city', label: t('City'), type: 'text', icon: FIELD_ICONS.address },
    { path: 'subject.country', label: t('Country'), type: 'text', icon: FIELD_ICONS.country },
    { path: 'subject.currency', label: t('Currency'), type: 'text', icon: FIELD_ICONS.currency },
    { path: 'subject.createdAt', label: t('Created'), type: 'date', icon: FIELD_ICONS.date },
  ];
};

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<Listed>[] => {
  const { t } = useTranslation('pms');

  return [
    moreColumn<Listed>(onOpen),
    column<Listed>('name', t('Property'), FIELD_ICONS.name, 240, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.name}</NameCell>
    )),
    column<Listed>('code', t('Code'), FIELD_ICONS.code, 110, (row) => (
      <TextCell>{row.code}</TextCell>
    )),
    column<Listed>('type', t('Type'), FIELD_ICONS.type, 150, (row) => (
      <TextCell>{t(label(row.type))}</TextCell>
    )),
    column<Listed>('city', t('City'), FIELD_ICONS.address, 150, (row) => (
      <TextCell>{row.city}</TextCell>
    )),
    column<Listed>('rooms', t('Sellable rooms'), FIELD_ICONS.room, 140, (row) => (
      <TextCell align="end">{`${row.sellableRooms} / ${row.rooms}`}</TextCell>
    )),
    column<Listed>('currency', t('Currency'), FIELD_ICONS.currency, 110, (row) => (
      <TextCell>{row.currency}</TextCell>
    )),
    column<Listed>('timezone', t('Time zone'), FIELD_ICONS.time, 180, (row) => (
      <TextCell>{row.timezone}</TextCell>
    )),
    column<Listed>('status', t('Status'), FIELD_ICONS.status, 120, (row) => (
      <StatusCell status={row.status} />
    )),
  ];
};

export const PropertiesPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const filters = useListFilterParams();
  const properties = useQuery(orpc.property.list.queryOptions({ input: filters }));
  const rows = properties.data?.items ?? [];

  return (
    <ListPage
      icon={IconBuilding}
      title={t('Properties')}
      allLabel={t('All properties')}
      recordType={TYPE}
      id="pms-properties"
      fields={useFields()}
      count={properties.data ? rows.length : undefined}
      action={
        can('pms.property.manage') && <AddButton recordType={TYPE}>{t('New property')}</AddButton>
      }
    >
      <CursorTable
        tableId="pms_properties"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={properties.isPending}
        error={properties.error}
        filtered={Boolean(filters.filter || filters.search)}
        empty={t('no-properties', 'No properties yet. Add the first hotel, camp or apartment.')}
      />
    </ListPage>
  );
};
