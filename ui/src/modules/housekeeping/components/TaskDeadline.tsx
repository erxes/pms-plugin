import { useTranslation } from 'react-i18next';
import { DateTimeText } from '~/components/Cells.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Task } from '~/lib/api.ts';
import { useNow } from '~/lib/useNow.ts';

export const TaskDeadline = ({ task }: { task: Pick<Task, 'status' | 'dueAt' | 'propertyId'> }) => {
  const { t } = useTranslation('pms');
  const now = useNow();
  const { dueAt, propertyId, status } = task;

  if (!dueAt)
    return (
      <span className="text-muted-foreground" aria-label={t('Not available')}>
        —
      </span>
    );

  const overdue = (status === 'open' || status === 'in_progress') && dueAt < now;

  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <DateTimeText propertyId={propertyId} value={dueAt} />
      {overdue && <StatusBadge status="overdue" />}
    </span>
  );
};
