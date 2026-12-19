import { IconTool } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { DisplayMenu, RecordTableInlineCell, useListDisplay, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DayText, NOT_AVAILABLE, Stay } from '~/components/Cells.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { AddButton, ListPage, totalOf } from '~/components/ListPage.tsx';
import {
  column,
  CursorTable,
  moreColumn,
  NameCell,
  StatusCell,
  TextCell,
} from '~/components/RecordList.tsx';
import { CATEGORIES } from '@/maintenance/constants/categories.ts';
import { PRIORITIES } from '@/housekeeping/constants/tasks.ts';
import { useAccess } from '~/lib/access.tsx';
import type { Order } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel, useOptions } from '~/lib/format.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { MemberName } from '~/components/MemberField.tsx';
import { orpc } from '~/orpc.ts';
import { OrderBoard } from '@/maintenance/components/OrderBoard.tsx';
import { ORDER_STATUSES } from '@/maintenance/constants/orderStates.ts';

const LIST = 'pms-maintenance';

const DISPLAYS = ['table', 'board'] as const;

const TYPE = RECORDS.maintenanceOrder.type;

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');

  const options = useOptions();

  const select = (path: `subject.${string}`, name: string, values: readonly string[]) => ({
    path,
    label: name,
    type: 'select' as const,
    options: options(values),
  });

  return [
    { path: 'subject.number', label: t('Number'), type: 'text', icon: FIELD_ICONS.number },
    {
      path: 'subject.description',
      label: t('Description'),
      type: 'text',
      icon: FIELD_ICONS.description,
    },
    { path: 'subject.roomNumber', label: t('Room'), type: 'text', icon: FIELD_ICONS.room },
    { ...select('subject.category', t('Category'), CATEGORIES), icon: FIELD_ICONS.category },
    { ...select('subject.status', t('Status'), ORDER_STATUSES), icon: FIELD_ICONS.status },
    { ...select('subject.priority', t('Priority'), PRIORITIES), icon: FIELD_ICONS.priority },
    { path: 'subject.assigneeId', label: t('Assignee'), type: 'member', icon: FIELD_ICONS.member },
    {
      path: 'subject.outOfOrder',
      label: t('Out of order'),
      type: 'boolean',
      icon: FIELD_ICONS.status,
    },
    {
      path: 'subject.plannedStart',
      label: t('Planned start'),
      type: 'date',
      icon: FIELD_ICONS.date,
    },
    { path: 'subject.createdAt', label: t('Created'), type: 'date', icon: FIELD_ICONS.date },
  ];
};

const Planned = ({ order }: { order: Order }) => {
  if (!order.plannedStart && !order.plannedEnd) return NOT_AVAILABLE;

  // One day once: "Nov 27", not "Nov 27 – Nov 27"; a range as "Nov 27 – 29".
  if (!order.plannedStart || !order.plannedEnd || order.plannedStart === order.plannedEnd) {
    return <DayText value={order.plannedStart ?? order.plannedEnd} />;
  }

  return <Stay checkIn={order.plannedStart} checkOut={order.plannedEnd} />;
};

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<Order>[] => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();

  return [
    moreColumn<Order>(onOpen),
    column<Order>('name', t('Number'), FIELD_ICONS.number, 110, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.number}</NameCell>
    )),
    column<Order>('description', t('Description'), FIELD_ICONS.description, 180, (row) => (
      <TextCell>{row.description}</TextCell>
    )),
    column<Order>('room', t('Room'), FIELD_ICONS.room, 150, (row) => (
      <RecordTableInlineCell>
        <span className="flex min-w-0 items-center gap-2">
          <span className="tabular-nums">{row.roomNumber ?? NOT_AVAILABLE}</span>
          {row.outOfOrder && <StatusBadge status="out_of_order" />}
        </span>
      </RecordTableInlineCell>
    )),
    column<Order>('category', t('Category'), FIELD_ICONS.category, 120, (row) => (
      <TextCell>{valueName(row.category)}</TextCell>
    )),
    column<Order>('priority', t('Priority'), FIELD_ICONS.priority, 100, (row) => (
      <StatusCell status={row.priority} />
    )),
    column<Order>('status', t('Status'), FIELD_ICONS.status, 120, (row) => (
      <StatusCell status={row.status} />
    )),
    column<Order>('assignee', t('Assignee'), FIELD_ICONS.member, 140, (row) => (
      <RecordTableInlineCell>
        <MemberName id={row.assigneeId} short />
      </RecordTableInlineCell>
    )),
    column<Order>('planned', t('Planned'), FIELD_ICONS.date, 160, (row) => (
      <TextCell>
        <Planned order={row} />
      </TextCell>
    )),
  ];
};

export const MaintenancePage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const { filters, ready, scopeError } = usePropertyListParams();
  const [display] = useListDisplay(LIST, DISPLAYS);
  const onOpen = (id: string) => open({ contentType: TYPE, contentId: id });

  const orders = useInfiniteQuery(
    orpc.maintenance.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, cursor }),
      enabled: ready,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = orders.data?.pages.flatMap((page) => page.items) ?? [];
  const columns = useColumns(onOpen);

  return (
    <ListPage
      icon={IconTool}
      title={t('Maintenance')}
      allLabel={t('All orders')}
      recordType={TYPE}
      id={LIST}
      fields={useFields()}
      count={totalOf(orders.data)}
      display={<DisplayMenu list={LIST} displays={DISPLAYS} />}
      action={
        can('pms.maintenance.manage') && <AddButton recordType={TYPE}>{t('New order')}</AddButton>
      }
    >
      {display === 'board' ? (
        <OrderBoard filters={filters} enabled={ready} onOpen={onOpen} />
      ) : (
        <CursorTable
          tableId="pms_maintenance"
          columns={columns}
          rows={rows}
          loading={orders.isPending}
          error={scopeError ?? orders.error}
          hasNextPage={orders.hasNextPage}
          fetchNextPage={() => void orders.fetchNextPage()}
          records={t('records-maintenance-orders', 'maintenance orders')}
          empty={{
            title: t('no-maintenance', 'No maintenance orders yet'),
            hint: t('no-maintenance-hint', 'Report a problem here or from a housekeeping task.'),
          }}
        />
      )}
    </ListPage>
  );
};
