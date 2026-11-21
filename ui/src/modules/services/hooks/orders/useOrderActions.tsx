import { IconCheck, IconHandStop, IconX } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { DetailAction } from '~/components/Actions.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { CancelOrderForm } from '@/services/components/orders/CancelOrderForm.tsx';
import { isOpen } from '@/services/utils/serviceOrder.ts';
import type { ServiceOrderRecord } from '@/services/types/orders.ts';

export const useOrderActions = (
  order: Pick<ServiceOrderRecord, 'id' | 'status'>,
): DetailAction[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const after = useAfterChange();
  const accept = useMutation(orpc.serviceOrder.accept.mutationOptions(after));
  const complete = useMutation(orpc.serviceOrder.complete.mutationOptions(after));
  const work = isOpen(order) && can('pms.service.work');

  return [
    {
      key: 'accept',
      label: t('Accept'),
      icon: IconHandStop,
      hidden: !work || order.status !== 'requested',
      run: () => accept.mutate({ id: order.id }),
    },
    {
      key: 'complete',
      label: t('Mark done'),
      icon: IconCheck,
      hidden: !work,
      run: () =>
        void confirm({
          message: t('Mark this done and charge it to the guest’s folio?'),
          options: confirmLabels,
        }).then(() => complete.mutate({ id: order.id })),
    },
    {
      key: 'cancel',
      destructive: true,
      label: t('Cancel service order'),
      icon: IconX,
      hidden: !work,
      form: (done) => <CancelOrderForm orderId={order.id} done={done} />,
    },
  ];
};
