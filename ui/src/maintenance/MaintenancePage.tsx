import { memberQueries } from '@erxes/core-contract/client';
import { IconPlus, IconTool } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, MemberInline } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DayText, YesNo } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { type ActiveProperty, ErrorText, ScopedPage } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { LoadMore, StatusFilter } from '../housekeeping/StatusFilter.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Inputs, Order } from '../lib/api.ts';
import { label } from '../lib/format.ts';
import { orpc } from '../orpc.ts';
import { type Open, OrderActions } from './OrderActions.tsx';
import { CancelOrderSheet, CompleteSheet, OrderSheet } from './OrderSheets.tsx';

const STATUSES = [
  'open',
  'in_progress',
  'completed',
  'closed',
  'cancelled',
] as const satisfies NonNullable<Inputs['maintenance']['list']['statuses']>;

type Status = (typeof STATUSES)[number];

const ACTIVE: Status[] = ['open', 'in_progress', 'completed'];

const Planned = ({ order }: { order: Order }) =>
  order.plannedStart || order.plannedEnd ? (
    <>
      <DayText value={order.plannedStart} />
      {' – '}
      <DayText value={order.plannedEnd} />
    </>
  ) : null;

const columnsOf = (onOpen: (open: Open) => void): Column<Order>[] => [
  { header: 'Number', cell: (row) => row.number },
  { header: 'Room', cell: (row) => row.roomNumber ?? '' },
  { header: 'Category', cell: (row) => label(row.category) },
  { header: 'Description', cell: (row) => row.description },
  { header: 'Priority', cell: (row) => <StatusBadge status={row.priority} /> },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
  {
    header: 'Assignee',
    cell: (row) => <MemberInline memberId={row.assigneeId} members={memberQueries} />,
  },
  { header: 'Planned', cell: (row) => <Planned order={row} /> },
  { header: 'Out of order', cell: (row) => <YesNo value={row.outOfOrder} /> },
  { header: 'Actions', cell: (row) => <OrderActions row={row} onOpen={onOpen} /> },
];

const Orders = ({
  property,
  open,
  onOpen,
}: {
  property: ActiveProperty;
  open: Open | null;
  onOpen: (open: Open | null) => void;
}) => {
  const { t } = useTranslation('pms');
  const [statuses, setStatuses] = useState<Status[]>(ACTIVE);

  const orders = useInfiniteQuery(
    orpc.maintenance.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ propertyId: property.id, statuses, cursor }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = orders.data?.pages.flatMap((page) => page.items) ?? [];
  const close = () => onOpen(null);
  const editing = open?.kind === 'edit' ? open.row : undefined;

  return (
    <div className="flex flex-col gap-3 p-4">
      <StatusFilter options={STATUSES} value={statuses} onChange={setStatuses} />
      <ErrorText error={orders.error} />
      <DataList
        rows={rows}
        rowKey={(row) => row.id}
        columns={columnsOf(onOpen)}
        empty={orders.isPending ? t('Loading…') : t('No maintenance orders')}
      />
      <LoadMore
        more={orders.hasNextPage}
        loading={orders.isFetchingNextPage}
        onMore={() => void orders.fetchNextPage()}
      />
      <OrderSheet
        propertyId={property.id}
        order={editing}
        open={open?.kind === 'new' || editing !== undefined}
        onClose={close}
      />
      <CompleteSheet
        currency={property.currency}
        order={open?.kind === 'complete' ? open.row : null}
        onClose={close}
      />
      <CancelOrderSheet order={open?.kind === 'cancel' ? open.row : null} onClose={close} />
    </div>
  );
};

export const MaintenancePage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [open, setOpen] = useState<Open | null>(null);

  const newOrder = can('pms.maintenance.manage') && (
    <Button onClick={() => setOpen({ kind: 'new' })}>
      <IconPlus />
      {t('New order')}
    </Button>
  );

  return (
    <ScopedPage icon={IconTool} crumbs={[{ label: t('Maintenance') }]} actions={() => newOrder}>
      {(property) => <Orders property={property} open={open} onOpen={setOpen} />}
    </ScopedPage>
  );
};
