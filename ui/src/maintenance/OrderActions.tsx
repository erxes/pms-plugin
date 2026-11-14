import { useMutation } from '@tanstack/react-query';
import { useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Act, RowActions } from '../frontdesk/RowActions.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Order } from '../lib/api.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

export type Open = { kind: 'new' } | { kind: 'edit' | 'complete' | 'cancel'; row: Order };

export const OrderActions = ({ row, onOpen }: { row: Order; onOpen: (open: Open) => void }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { confirm } = useConfirm();
  const after = useAfterChange();
  const start = useMutation(orpc.maintenance.start.mutationOptions(after));
  const close = useMutation(orpc.maintenance.close.mutationOptions(after));
  const block = useMutation(orpc.maintenance.setOutOfOrder.mutationOptions(after));
  const active = row.status === 'open' || row.status === 'in_progress';
  const manage = can('pms.maintenance.manage');
  const work = active && can('pms.maintenance.work');
  const pending = start.isPending || close.isPending || block.isPending;
  const blockable = manage && row.roomId !== null && (active || row.status === 'completed');

  const closeOrder = () =>
    void confirm({ message: t('Close this order and release the room?') }).then(() =>
      close.mutate({ id: row.id }),
    );

  return (
    <RowActions>
      {manage && active && <Act onClick={() => onOpen({ kind: 'edit', row })}>{t('Edit')}</Act>}
      {work && row.status === 'open' && (
        <Act disabled={pending} onClick={() => start.mutate({ id: row.id })}>
          {t('Start')}
        </Act>
      )}
      {work && <Act onClick={() => onOpen({ kind: 'complete', row })}>{t('Complete')}</Act>}
      {blockable && (
        <Act
          disabled={pending}
          onClick={() => block.mutate({ id: row.id, outOfOrder: !row.outOfOrder })}
        >
          {row.outOfOrder ? t('Back in order') : t('Out of order')}
        </Act>
      )}
      {can('pms.maintenance.close') && row.status === 'completed' && (
        <Act disabled={pending} onClick={closeOrder}>
          {t('Close')}
        </Act>
      )}
      {manage && active && <Act onClick={() => onOpen({ kind: 'cancel', row })}>{t('Cancel')}</Act>}
    </RowActions>
  );
};
