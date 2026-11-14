import { useMutation } from '@tanstack/react-query';
import { useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Act, RowActions } from '../frontdesk/RowActions.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Task } from '../lib/api.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

export type Open = { kind: 'new' } | { kind: 'assign' | 'inspect' | 'reopen' | 'issue'; row: Task };

export const TaskActions = ({ row, onOpen }: { row: Task; onOpen: (open: Open) => void }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { confirm } = useConfirm();
  const after = useAfterChange();
  const start = useMutation(orpc.housekeeping.start.mutationOptions(after));
  const complete = useMutation(orpc.housekeeping.complete.mutationOptions(after));
  const cancel = useMutation(orpc.housekeeping.cancel.mutationOptions(after));
  const active = row.status === 'open' || row.status === 'in_progress';
  const manage = active && can('pms.housekeeping.manage');
  const work = active && can('pms.housekeeping.work');
  const inspect = can('pms.housekeeping.inspect');
  const pending = start.isPending || complete.isPending || cancel.isPending;

  const cancelTask = () =>
    void confirm({ message: t('Cancel this task?') }).then(() => cancel.mutate({ id: row.id }));

  return (
    <RowActions>
      {manage && <Act onClick={() => onOpen({ kind: 'assign', row })}>{t('Assign')}</Act>}
      {work && row.status === 'open' && (
        <Act disabled={pending} onClick={() => start.mutate({ id: row.id })}>
          {t('Start')}
        </Act>
      )}
      {work && (
        <Act disabled={pending} onClick={() => complete.mutate({ id: row.id })}>
          {t('Complete')}
        </Act>
      )}
      {inspect && row.status === 'awaiting_inspection' && (
        <Act onClick={() => onOpen({ kind: 'inspect', row })}>{t('Inspect')}</Act>
      )}
      {inspect && (row.status === 'awaiting_inspection' || row.status === 'done') && (
        <Act onClick={() => onOpen({ kind: 'reopen', row })}>{t('Reopen')}</Act>
      )}
      {work && <Act onClick={() => onOpen({ kind: 'issue', row })}>{t('Report issue')}</Act>}
      {manage && (
        <Act disabled={pending} onClick={cancelTask}>
          {t('Cancel')}
        </Act>
      )}
    </RowActions>
  );
};
