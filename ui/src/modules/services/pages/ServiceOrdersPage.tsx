import { IconChecklist } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { RecordTableInlineCell, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, GuestName, Money } from '~/components/Cells.tsx';
import { AddButton, ListPage } from '~/components/ListPage.tsx';
import { MemberName } from '~/components/MemberField.tsx';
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
import { useLabel, useOptions } from '~/lib/format.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useDurationText } from '@/services/hooks/menu/useServiceHoursText.ts';
import { ORDER_CHANNELS, SERVICE_ORDER_STATUSES } from '@/services/constants/orders.ts';
import { orderName } from '@/services/utils/serviceOrder.ts';
import type { ServiceOrderRecord } from '@/services/types/orders.ts';

const TYPE = RECORDS.serviceOrder.type;

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');
  const options = useOptions();

  return [
    { path: 'subject.name', label: t('Service'), type: 'text', icon: FIELD_ICONS.name },
    { path: 'subject.roomNumber', label: t('Room'), type: 'text', icon: FIELD_ICONS.room },
    {
      path: 'subject.status',
      label: t('Status'),
      type: 'select',
      options: options(SERVICE_ORDER_STATUSES),
      icon: FIELD_ICONS.status,
    },
    {
      path: 'subject.channel',
      label: t('Ordered by'),
      type: 'select',
      options: options(ORDER_CHANNELS),
      icon: FIELD_ICONS.type,
    },
    { path: 'subject.assigneeId', label: t('Assignee'), type: 'member', icon: FIELD_ICONS.member },
    { path: 'subject.wantedAt', label: t('Requested start'), type: 'date', icon: FIELD_ICONS.time },
    { path: 'subject.createdAt', label: t('Ordered'), type: 'date', icon: FIELD_ICONS.date },
  ];
};

type Row = ServiceOrderRecord;

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<Row>[] => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const duration = useDurationText();

  return [
    moreColumn<Row>(onOpen),
    column<Row>('name', t('Service'), FIELD_ICONS.name, 200, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{orderName(row)}</NameCell>
    )),
    column<Row>('room', t('Room'), FIELD_ICONS.room, 90, (row) => (
      <TextCell>{row.roomNumber}</TextCell>
    )),
    column<Row>('guest', t('Guest'), FIELD_ICONS.customer, 170, (row) => (
      <TextCell>
        <GuestName name={row.guestName} />
      </TextCell>
    )),
    column<Row>('status', t('Status'), FIELD_ICONS.status, 130, (row) => (
      <StatusCell status={row.status} />
    )),
    column<Row>('wantedAt', t('Requested start'), FIELD_ICONS.time, 230, (row) => (
      <TextCell>
        <DateTimeText value={row.wantedAt} timezone={row.timezone} />
      </TextCell>
    )),
    column<Row>('durationMinutes', t('Duration'), FIELD_ICONS.time, 180, (row) => (
      <TextCell>{duration(row.durationMinutes) || '—'}</TextCell>
    )),
    column<Row>('amount', t('Amount'), FIELD_ICONS.amount, 130, (row) => (
      <TextCell align="end">
        <Money amount={row.quantity * row.unitPrice} currency={row.currency} />
      </TextCell>
    )),
    column<Row>('assignee', t('Assignee'), FIELD_ICONS.member, 200, (row) => (
      <RecordTableInlineCell>
        <MemberName id={row.assigneeId} />
      </RecordTableInlineCell>
    )),
    column<Row>('channel', t('Ordered by'), FIELD_ICONS.type, 150, (row) => (
      <TextCell>{valueName(row.channel)}</TextCell>
    )),
    column<Row>('reservation', t('Reservation'), FIELD_ICONS.reservation, 140, (row) => (
      <TextCell>{row.reservationNumber}</TextCell>
    )),
    column<Row>('property', t('Property'), FIELD_ICONS.property, 180, (row) => (
      <TextCell>{row.propertyName}</TextCell>
    )),
    column<Row>('createdAt', t('Ordered'), FIELD_ICONS.date, 230, (row) => (
      <TextCell>
        <DateTimeText propertyId={row.propertyId} value={row.createdAt} />
      </TextCell>
    )),
  ];
};

export const ServiceOrdersPage = () => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const { can } = useAccess();
  const { filters, ready, scopeError } = usePropertyListParams();

  const orders = useInfiniteQuery(
    orpc.serviceOrder.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, cursor }),
      enabled: ready,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = orders.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <ListPage
      icon={IconChecklist}
      title={t('Service orders')}
      allLabel={t('All service orders')}
      recordType={TYPE}
      id="pms-services"
      fields={useFields()}
      count={orders.data ? rows.length : undefined}
      capped={orders.hasNextPage}
      action={
        can('pms.service.work') && <AddButton recordType={TYPE}>{t('Order a service')}</AddButton>
      }
    >
      <CursorTable
        tableId="pms_services"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={orders.isPending}
        error={scopeError ?? orders.error}
        hasNextPage={orders.hasNextPage}
        fetchNextPage={() => void orders.fetchNextPage()}
        records={t('records-service-orders', 'service orders')}
        empty={{
          title: t('no-service-orders', 'No service orders yet'),
          hint: t(
            'no-service-orders-hint',
            'Guests order from the hotel’s app while they stay; the desk orders for them from the reservation.',
          ),
        }}
      />
    </ListPage>
  );
};
