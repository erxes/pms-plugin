import { IconReceipt2 } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, GuestName, Money } from '~/components/Cells.tsx';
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
import { useOptions } from '~/lib/format.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { CHECK_STATUSES, type CheckListed } from '@/restaurant/types.ts';

const TYPE = RECORDS.check.type;

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');
  const options = useOptions();

  return [
    { path: 'subject.number', label: t('Number'), type: 'text', icon: FIELD_ICONS.number },
    { path: 'subject.tableName', label: t('Table'), type: 'text', icon: FIELD_ICONS.name },
    {
      path: 'subject.status',
      label: t('Status'),
      type: 'select',
      options: options(CHECK_STATUSES),
      icon: FIELD_ICONS.status,
    },
    { path: 'subject.roomNumber', label: t('Room'), type: 'text', icon: FIELD_ICONS.room },
    {
      path: 'subject.total',
      label: t('Last priced total'),
      type: 'number',
      icon: FIELD_ICONS.amount,
    },
    { path: 'subject.createdBy', label: t('Opened by'), type: 'member', icon: FIELD_ICONS.member },
    { path: 'subject.createdAt', label: t('Opened'), type: 'date', icon: FIELD_ICONS.date },
    { path: 'subject.closedAt', label: t('Closed'), type: 'date', icon: FIELD_ICONS.date },
  ];
};

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<CheckListed>[] => {
  const { t } = useTranslation('pms');

  return [
    moreColumn<CheckListed>(onOpen),
    column<CheckListed>('number', t('Check'), FIELD_ICONS.number, 140, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.number}</NameCell>
    )),
    column<CheckListed>('table', t('Table'), FIELD_ICONS.name, 100, (row) => (
      <TextCell>{row.tableName}</TextCell>
    )),
    column<CheckListed>('outlet', t('Outlet'), FIELD_ICONS.property, 160, (row) => (
      <TextCell>{row.outletName}</TextCell>
    )),
    column<CheckListed>('status', t('Status'), FIELD_ICONS.status, 110, (row) => (
      <StatusCell status={row.status} />
    )),
    column<CheckListed>('total', t('Last priced total'), FIELD_ICONS.amount, 140, (row) => (
      <TextCell align="end">
        <Money amount={row.total} currency={row.currency} />
      </TextCell>
    )),
    column<CheckListed>('room', t('Room'), FIELD_ICONS.room, 90, (row) => (
      <TextCell>{row.roomNumber}</TextCell>
    )),
    column<CheckListed>('guest', t('Guest'), FIELD_ICONS.customer, 170, (row) => (
      <TextCell>{row.reservationId && <GuestName name={row.guestName} />}</TextCell>
    )),
    column<CheckListed>('folio', t('Folio'), FIELD_ICONS.folio, 140, (row) => (
      <TextCell>{row.folioNumber}</TextCell>
    )),
    column<CheckListed>('createdAt', t('Opened'), FIELD_ICONS.date, 220, (row) => (
      <TextCell>
        <DateTimeText value={row.createdAt} timezone={row.timezone} />
      </TextCell>
    )),
  ];
};

export const ChecksPage = () => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const { can } = useAccess();
  const { filters, ready, scopeError } = usePropertyListParams();

  const checks = useInfiniteQuery(
    orpc.check.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, cursor }),
      enabled: ready,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = checks.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <ListPage
      icon={IconReceipt2}
      title={t('Checks')}
      allLabel={t('All checks')}
      recordType={TYPE}
      id="pms-checks"
      fields={useFields()}
      count={checks.data ? rows.length : undefined}
      capped={checks.hasNextPage}
      action={can('pms.check.work') && <AddButton recordType={TYPE}>{t('Open a check')}</AddButton>}
    >
      <CursorTable
        tableId="pms_checks"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={checks.isPending}
        error={scopeError ?? checks.error}
        hasNextPage={checks.hasNextPage}
        fetchNextPage={() => void checks.fetchNextPage()}
        records={t('records-checks', 'checks')}
        empty={{
          title: t('no-checks', 'No checks yet'),
          hint: t(
            'no-checks-hint',
            'A check is a table’s bill at a restaurant or bar. It is charged to a guest’s room or paid on the spot.',
          ),
        }}
      />
    </ListPage>
  );
};
