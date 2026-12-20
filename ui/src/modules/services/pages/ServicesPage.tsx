import { IconBellRinging } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { editorText, useOpenRecord } from 'erxes-ui';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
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
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import type { MenuLine } from '@/services/types/menu.ts';
import { useServiceHoursText } from '@/services/hooks/menu/useServiceHoursText.ts';

const TYPE = RECORDS.service.type;

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');

  return [
    { path: 'subject.name', label: t('Name'), type: 'text', icon: FIELD_ICONS.name },
    { path: 'subject.active', label: t('On the menu'), type: 'boolean', icon: FIELD_ICONS.status },
    { path: 'subject.price', label: t('Price'), type: 'number', icon: FIELD_ICONS.amount },
    {
      path: 'subject.description',
      label: t('Description'),
      type: 'text',
      icon: FIELD_ICONS.description,
    },
  ];
};

/** Service hours show only when a listed service has them, so no column sits empty. */
const useColumns = (
  rows: MenuLine[],
  onOpen: (id: string) => void,
): RecordTableColumnDef<MenuLine>[] => {
  const { t } = useTranslation('pms');
  const hoursText = useServiceHoursText();

  const hours = column<MenuLine>('hours', t('Service hours'), FIELD_ICONS.time, 200, (row) => (
    <TextCell>{hoursText(row) || '—'}</TextCell>
  ));

  return [
    moreColumn<MenuLine>(onOpen),
    column<MenuLine>('name', t('Service'), FIELD_ICONS.name, 220, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.name}</NameCell>
    )),
    column<MenuLine>('price', t('Price'), FIELD_ICONS.amount, 140, (row) => (
      <TextCell align="end">
        <Money amount={row.price} currency={row.currency} />
      </TextCell>
    )),
    ...(rows.some((row) => hoursText(row)) ? [hours] : []),
    column<MenuLine>('description', t('Description'), FIELD_ICONS.description, 260, (row) => (
      <TextCell>{editorText(row.description)}</TextCell>
    )),
    column<MenuLine>('status', t('Status'), FIELD_ICONS.status, 120, (row) => (
      <StatusCell status={row.active ? 'active' : 'inactive'} />
    )),
  ];
};

/** Every property's menu: what guests can order during a stay, added and priced here. */
export const ServicesPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const { filters, ready, scopeError } = usePropertyListParams();

  const services = useInfiniteQuery(
    orpc.service.page.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, cursor }),
      enabled: ready,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = services.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <ListPage
      icon={IconBellRinging}
      title={t('Services')}
      allLabel={t('All services')}
      recordType={TYPE}
      id="pms-service-menu"
      fields={useFields()}
      count={totalOf(services.data)}
      action={
        can('pms.service.manage') && <AddButton recordType={TYPE}>{t('Add service')}</AddButton>
      }
    >
      <CursorTable
        tableId="pms_service_menu"
        columns={useColumns(rows, (id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={services.isPending}
        error={scopeError ?? services.error}
        hasNextPage={services.hasNextPage}
        fetchNextPage={() => void services.fetchNextPage()}
        records={t('records-services', 'services')}
        empty={{
          title: t('no-services', 'No services yet'),
          hint: t(
            'no-services-hint',
            'Add what guests can order during a stay: a massage, the pool, a sauna.',
          ),
        }}
      />
    </ListPage>
  );
};
