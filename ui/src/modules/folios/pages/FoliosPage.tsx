import { IconReceipt } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { ListPage, totalOf } from '~/components/ListPage.tsx';
import {
  column,
  CursorTable,
  moreColumn,
  NameCell,
  StatusCell,
  TextCell,
} from '~/components/RecordList.tsx';
import type { FolioListed } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useOptions } from '~/lib/format.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { CUSTOMER_TYPE, RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { BalanceAmount } from '@/folios/components/BalanceAmount.tsx';
import { STATUSES } from '@/folios/constants/folioStatuses.ts';

const TYPE = RECORDS.folio.type;

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');
  const options = useOptions();

  return [
    { path: 'subject.number', label: t('Folio'), type: 'text', icon: FIELD_ICONS.number },
    {
      path: 'subject.reservationNumber',
      label: t('Reservation'),
      type: 'text',
      icon: FIELD_ICONS.reservation,
    },
    {
      path: 'subject.customerName',
      label: t('Guest'),
      type: 'text',
      icon: FIELD_ICONS.customer,
    },
    {
      path: 'subject.status',
      label: t('Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: options(STATUSES),
    },
    { path: 'subject.balance', label: t('Balance'), type: 'number', icon: FIELD_ICONS.amount },
    {
      path: 'subject.unsettled',
      label: t('Has a balance'),
      type: 'boolean',
      icon: FIELD_ICONS.amount,
    },
    { path: 'subject.createdAt', label: t('Created'), type: 'date', icon: FIELD_ICONS.date },
    { path: 'subject.closedAt', label: t('Closed'), type: 'date', icon: FIELD_ICONS.date },
  ];
};

const CustomerCell = ({ row }: { row: FolioListed }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const { customerId, customerName } = row;

  return customerId ? (
    <NameCell onOpen={() => open({ contentType: CUSTOMER_TYPE, contentId: customerId })}>
      {customerName ?? t('Guest')}
    </NameCell>
  ) : (
    <TextCell>{customerName}</TextCell>
  );
};

const money = (amount: number, row: FolioListed) => (
  <TextCell align="end">
    <Money amount={amount} currency={row.currency} />
  </TextCell>
);

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<FolioListed>[] => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();

  return [
    moreColumn<FolioListed>(onOpen),
    column<FolioListed>('name', t('Folio'), FIELD_ICONS.number, 120, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.number}</NameCell>
    )),
    // Beside the number, so it still shows while a folio's panel narrows the list.
    column<FolioListed>('balance', t('Balance'), FIELD_ICONS.amount, 130, (row) => (
      <TextCell align="end">
        <BalanceAmount balance={row.totals.balance} currency={row.currency} />
      </TextCell>
    )),
    column<FolioListed>('reservation', t('Reservation'), FIELD_ICONS.reservation, 120, (row) => {
      const { reservationId } = row;

      if (row.groupId) return <TextCell>{row.groupName || t('Master folio')}</TextCell>;

      return reservationId === null ? (
        <TextCell>{t('Walk-in')}</TextCell>
      ) : (
        <NameCell
          onOpen={() => open({ contentType: RECORDS.reservation.type, contentId: reservationId })}
        >
          {row.reservationNumber}
        </NameCell>
      );
    }),
    column<FolioListed>('customer', t('Guest'), FIELD_ICONS.customer, 160, (row) => (
      <CustomerCell row={row} />
    )),
    column<FolioListed>('status', t('Status'), FIELD_ICONS.status, 120, (row) => (
      <StatusCell status={row.status} />
    )),
    column<FolioListed>('charges', t('Charges'), FIELD_ICONS.amount, 130, (row) =>
      money(row.totals.charges, row),
    ),
    column<FolioListed>('paid', t('Paid less refunds'), FIELD_ICONS.amount, 130, (row) =>
      money(row.totals.paid - row.totals.refunded, row),
    ),
    column<FolioListed>('createdAt', t('Created'), FIELD_ICONS.date, 170, (row) => (
      <TextCell>
        <DateTimeText propertyId={row.propertyId} value={row.createdAt} />
      </TextCell>
    )),
  ];
};

export const FoliosPage = () => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const { filters, ready, scopeError } = usePropertyListParams();

  const folios = useInfiniteQuery(
    orpc.folio.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, cursor }),
      enabled: ready,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = folios.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <ListPage
      icon={IconReceipt}
      title={t('Folios')}
      allLabel={t('All folios')}
      recordType={TYPE}
      id="pms-folios"
      fields={useFields()}
      count={totalOf(folios.data)}
    >
      <CursorTable
        tableId="pms_folios"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={folios.isPending}
        error={scopeError ?? folios.error}
        hasNextPage={folios.hasNextPage}
        fetchNextPage={() => void folios.fetchNextPage()}
        records={t('records-folios', 'folios')}
        minor={['reservation', 'charges', 'paid', 'createdAt']}
        empty={{
          title: t('no-folios', 'No folios yet'),
          hint: t('no-folios-hint', 'Each reservation gets a folio for its charges and payments.'),
        }}
      />
    </ListPage>
  );
};
