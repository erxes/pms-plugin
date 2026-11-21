import type { TRecordSlotProps } from 'erxes-ui';
import { Loaded } from '~/components/Panel.tsx';
import { useServiceOrder } from '@/services/hooks/orders/useServiceOrder.ts';
import { OrderDetailContent } from './OrderDetailContent.tsx';

export const ServiceOrderDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useServiceOrder(contentId)}>
    {(order) => <OrderDetailContent order={order} />}
  </Loaded>
);
