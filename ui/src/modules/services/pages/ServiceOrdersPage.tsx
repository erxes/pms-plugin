import { IconChecklist } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { DisplayMenu, RecordTableInlineCell, useListDisplay, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, GuestName, Money } from '~/components/Cells.tsx';
import { AddButton, ListPage, totalOf } from '~/components/ListPage.tsx';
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
import { useOptions } from '~/lib/format.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { ServiceOrderBoard } from '@/services/components/orders/ServiceOrderBoard.tsx';
import { useDurationText } from '@/services/hooks/menu/useServiceHoursText.ts';
import {
  ORDER_CHANNELS,
  ORDER_REFRESH_MS,
  SERVICE_ORDER_STATUSES,
} from '@/services/constants/orders.ts';
import { orderName } from '@/services/utils/serviceOrder.ts';
import type { ServiceOrderRecord } from '@/services/types/orders.ts';

const LIST = 'pms-services';

const DISPLAYS = ['table', 'board'] as const;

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
  const duration = useDurationText();

  return [
    moreColumn<Row>(onOpen),
    column<Row>('name', t('Service'), FIELD_ICONS.name, 180, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{orderName(row)}</NameCell>
    )),
    column<Row>('room', t('Room'), FIELD_ICONS.room, 80, (row) => (
      <TextCell>{row.roomNumber}</TextCell>
    )),
    column<Row>('guest', t('Guest'), FIELD_ICONS.customer, 160, (row) => (
      <TextCell>
        <GuestName name={row.guestName} />
      </TextCell>
    )),
    column<Row>('status', t('Status'), FIELD_ICONS.status, 120, (row) => (
      <StatusCell status={row.status} />
    )),
    column<Row>('wantedAt', t('Requested start'), FIELD_ICONS.time, 180, (row) => (
      <TextCell>
        {row.wantedAt ? (
          <DateTimeText value={row.wantedAt} timezone={row.timezone} />
        ) : (
          t('service-unscheduled', 'Time not set')
        )}
      </TextCell>
    )),
    column<Row>('durationMinutes', t('Duration'), FIELD_ICONS.time, 110, (row) => (
      <TextCell>{duration(row.durationMinutes) || '—'}</TextCell>
    )),
    column<Row>('amount', t('Amount'), FIELD_ICONS.amount, 120, (row) => (
      <TextCell align="end">
        <Money amount={row.quantity * row.unitPrice} currency={row.currency} />
      </TextCell>
    )),
    column<Row>('chargedAmount', t('Charged'), FIELD_ICONS.folio, 130, (row) => (
      <TextCell align="end">
        {row.chargedAmount === null ? (
          '—'
        ) : (
          <Money amount={row.chargedAmount} currency={row.currency} />
        )}
      </TextCell>
    )),
    column<Row>('assignee', t('Assignee'), FIELD_ICONS.member, 160, (row) => (
      <RecordTableInlineCell>
        <MemberName id={row.assigneeId} short />
      </RecordTableInlineCell>
    )),
  ];
};

export const ServiceOrdersPage = () => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const { can } = useAccess();
  const { filters, ready, scopeError } = usePropertyListParams();
  const [display] = useListDisplay(LIST, DISPLAYS);
  const onOpen = (id: string) => open({ contentType: TYPE, contentId: id });

  const orders = useInfiniteQuery(
    orpc.serviceOrder.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, cursor }),
      enabled: ready,
      refetchInterval: display === 'table' ? ORDER_REFRESH_MS : false,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = orders.data?.pages.flatMap((page) => page.items) ?? [];
  const columns = useColumns(onOpen);

  return (
    <ListPage
      icon={IconChecklist}
      title={t('Service orders')}
      allLabel={t('All service orders')}
      recordType={TYPE}
      id={LIST}
      fields={useFields()}
      count={totalOf(orders.data)}
      display={<DisplayMenu list={LIST} displays={DISPLAYS} />}
      action={
        can('pms.service.work') && <AddButton recordType={TYPE}>{t('Order a service')}</AddButton>
      }
    >
      {display === 'board' ? (
        <ServiceOrderBoard filters={filters} enabled={ready} onOpen={onOpen} />
      ) : (
        <CursorTable
          tableId="pms_services"
          columns={columns}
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
      )}
    </ListPage>
  );
};
