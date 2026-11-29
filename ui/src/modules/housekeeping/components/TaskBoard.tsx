import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '~/components/Cells.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { type BoardDrop, StatusBoard } from '~/components/StatusBoard.tsx';
import type { Inputs, Task } from '~/lib/api.ts';
import { useLabel } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';

/** The board's columns: a task's way from dirty to clean. Cancelled tasks stay in the table. */
const COLUMNS = ['open', 'in_progress', 'awaiting_inspection', 'done'] as const;

type Column = (typeof COLUMNS)[number];

type Filters = Omit<Inputs['housekeeping']['list'], 'statuses' | 'cursor'>;

const useDrop = () => {
  const start = useMutation(orpc.housekeeping.start.mutationOptions());
  const complete = useMutation(orpc.housekeeping.complete.mutationOptions());
  const inspect = useMutation(orpc.housekeeping.inspect.mutationOptions());
  const reopen = useMutation(orpc.housekeeping.reopen.mutationOptions());

  return (task: Task, to: Column): BoardDrop => {
    const { id, status } = task;
    const active = status === 'open' || status === 'in_progress';

    if (status === 'open' && to === 'in_progress') return start.mutateAsync({ id });

    if (active && (to === 'awaiting_inspection' || to === 'done'))
      // A checklist is ticked in the task's form.
      return task.checklist.length ? 'open' : complete.mutateAsync({ id });

    if (status === 'awaiting_inspection' && to === 'done')
      return inspect.mutateAsync({ id, passed: true });

    if ((status === 'awaiting_inspection' || status === 'done') && to === 'open')
      return reopen.mutateAsync({ id });

    return null;
  };
};

const TaskCard = ({ row: task }: { row: Task }) => {
  const valueName = useLabel();

  return (
    <>
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {valueName(task.type)}
        </span>
        {task.priority !== 'normal' && <StatusBadge status={task.priority} />}
      </div>
      <div className="flex min-w-0 text-xs text-muted-foreground">
        <MemberName id={task.assigneeId} plain />
      </div>
      {task.dueAt && (
        <span className="text-xs text-muted-foreground">
          <DateTimeText propertyId={task.propertyId} value={task.dueAt} />
        </span>
      )}
    </>
  );
};

/** Housekeeping as a board: drag a room's task from open to clean. */
export const TaskBoard = ({
  filters,
  enabled,
  onOpen,
}: {
  filters: Filters;
  enabled: boolean;
  onOpen: (id: string) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <StatusBoard<Task, Column>
      statuses={COLUMNS}
      query={(status) =>
        orpc.housekeeping.list.infiniteOptions({
          input: (cursor: string | undefined) => ({ ...filters, statuses: [status], cursor }),
          enabled,
          initialPageParam: undefined,
          getNextPageParam: (page) => page.nextCursor ?? undefined,
        })
      }
      title={(task) => t('Room {{number}}', { number: task.roomNumber })}
      card={TaskCard}
      onOpen={(task) => onOpen(task.id)}
      onDrop={useDrop()}
    />
  );
};
