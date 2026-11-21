import type { TRecordSlotProps } from 'erxes-ui';
import { PanelTitle } from '~/components/Panel.tsx';
import { useServiceOrder } from '@/services/hooks/orders/useServiceOrder.ts';
import { orderName } from '@/services/utils/serviceOrder.ts';

export const ServiceOrderTitle = ({ contentId }: TRecordSlotProps) => {
  const order = useServiceOrder(contentId);

  return (
    <PanelTitle loading={order.isPending} error={order.error} status={order.data?.status}>
      {order.data && orderName(order.data)}
    </PanelTitle>
  );
};
