import { memberQueries } from '@erxes/core-contract/client';
import { IconPlus, IconSparkles } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, MemberInline } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { type ActiveProperty, ErrorText, ScopedPage } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Task } from '../lib/api.ts';
import { label } from '../lib/format.ts';
import { orpc } from '../orpc.ts';
import { IssueSheet } from './IssueSheet.tsx';
import { TASK_STATUSES } from './options.ts';
import { LoadMore, StatusFilter } from './StatusFilter.tsx';
import { type Open, TaskActions } from './TaskActions.tsx';
import { AssignSheet, InspectSheet, NewTaskSheet, ReopenSheet } from './TaskSheets.tsx';

type Status = (typeof TASK_STATUSES)[number];

const ACTIVE: Status[] = ['open', 'in_progress', 'awaiting_inspection'];

const columnsOf = (onOpen: (open: Open) => void): Column<Task>[] => [
  { header: 'Room', cell: (row) => row.roomNumber },
  { header: 'Type', cell: (row) => label(row.type) },
  { header: 'Priority', cell: (row) => <StatusBadge status={row.priority} /> },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
  {
    header: 'Assignee',
    cell: (row) => <MemberInline memberId={row.assigneeId} members={memberQueries} />,
  },
  { header: 'Due', cell: (row) => <DateTimeText value={row.dueAt} /> },
  { header: 'Notes', cell: (row) => row.notes },
  { header: 'Actions', cell: (row) => <TaskActions row={row} onOpen={onOpen} /> },
];

const Tasks = ({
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

  const tasks = useInfiniteQuery(
    orpc.housekeeping.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ propertyId: property.id, statuses, cursor }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = tasks.data?.pages.flatMap((page) => page.items) ?? [];
  const close = () => onOpen(null);

  return (
    <div className="flex flex-col gap-3 p-4">
      <StatusFilter options={TASK_STATUSES} value={statuses} onChange={setStatuses} />
      <ErrorText error={tasks.error} />
      <DataList
        rows={rows}
        rowKey={(row) => row.id}
        columns={columnsOf(onOpen)}
        empty={tasks.isPending ? t('Loading…') : t('No housekeeping tasks')}
      />
      <LoadMore
        more={tasks.hasNextPage}
        loading={tasks.isFetchingNextPage}
        onMore={() => void tasks.fetchNextPage()}
      />
      <NewTaskSheet propertyId={property.id} open={open?.kind === 'new'} onClose={close} />
      <AssignSheet task={open?.kind === 'assign' ? open.row : null} onClose={close} />
      <InspectSheet task={open?.kind === 'inspect' ? open.row : null} onClose={close} />
      <ReopenSheet task={open?.kind === 'reopen' ? open.row : null} onClose={close} />
      <IssueSheet task={open?.kind === 'issue' ? open.row : null} onClose={close} />
    </div>
  );
};

export const HousekeepingPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [open, setOpen] = useState<Open | null>(null);

  const newTask = can('pms.housekeeping.manage') && (
    <Button onClick={() => setOpen({ kind: 'new' })}>
      <IconPlus />
      {t('New task')}
    </Button>
  );

  return (
    <ScopedPage icon={IconSparkles} crumbs={[{ label: t('Housekeeping') }]} actions={() => newTask}>
      {(property) => <Tasks property={property} open={open} onOpen={setOpen} />}
    </ScopedPage>
  );
};
