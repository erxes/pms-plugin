import { IconChefHat } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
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
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import type { Outlet } from '@/restaurant/types.ts';

const TYPE = RECORDS.outlet.type;

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');

  return [
    { path: 'subject.name', label: t('Name'), type: 'text', icon: FIELD_ICONS.name },
    { path: 'subject.active', label: t('Active'), type: 'boolean', icon: FIELD_ICONS.status },
  ];
};

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<Outlet>[] => {
  const { t } = useTranslation('pms');

  return [
    moreColumn<Outlet>(onOpen),
    column<Outlet>('name', t('Outlet'), FIELD_ICONS.name, 240, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.name}</NameCell>
    )),
    column<Outlet>('property', t('Property'), FIELD_ICONS.property, 200, (row) => (
      <TextCell>{row.propertyName}</TextCell>
    )),
    column<Outlet>('status', t('Status'), FIELD_ICONS.status, 120, (row) => (
      <StatusCell status={row.active ? 'active' : 'inactive'} />
    )),
  ];
};

export const OutletsPage = () => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const { can } = useAccess();
  const { filters, ready, scopeError } = usePropertyListParams();
  const outlets = useQuery(orpc.outlet.list.queryOptions({ input: filters, enabled: ready }));
  const rows = outlets.data ?? [];

  return (
    <ListPage
      icon={IconChefHat}
      title={t('Outlets')}
      allLabel={t('All outlets')}
      recordType={TYPE}
      id="pms-outlets"
      fields={useFields()}
      count={outlets.data?.length}
      action={
        can('pms.outlet.manage') && <AddButton recordType={TYPE}>{t('New outlet')}</AddButton>
      }
    >
      <CursorTable
        tableId="pms_outlets"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={outlets.isPending}
        error={scopeError ?? outlets.error}
        hasNextPage={false}
        fetchNextPage={() => undefined}
        records={t('records-outlets', 'outlets')}
        empty={{
          title: t('no-outlets', 'No restaurants or bars yet'),
          hint: t(
            'no-outlets-hint',
            'Add the hotel’s restaurant or bar, then its menu. Staff open checks on it.',
          ),
        }}
      />
    </ListPage>
  );
};
