import { TZDate } from '@date-fns/tz';
import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Task } from '~/lib/api.ts';
import { useTimezone } from '~/lib/property.tsx';
import { useNow } from '~/lib/useNow.ts';

export const TaskDeadline = ({ task }: { task: Pick<Task, 'status' | 'dueAt' | 'propertyId'> }) => {
  const { t } = useTranslation('pms');
  const now = useNow();
  const format = useFormat();
  const { dueAt, propertyId, status } = task;
  const timezone = useTimezone(propertyId);

  if (!dueAt)
    return (
      <span className="text-muted-foreground" aria-label={t('Not available')}>
        —
      </span>
    );

  const overdue = (status === 'open' || status === 'in_progress') && dueAt < now;
  const at = timezone ? new TZDate(dueAt.getTime(), timezone) : dueAt;

  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="whitespace-nowrap">
        {format.date(at, at.getFullYear() === now.getFullYear() ? 'MMM d, HH:mm' : 'MMM d, yyyy')}
      </span>
      {overdue && <StatusBadge status="overdue" />}
    </span>
  );
};
