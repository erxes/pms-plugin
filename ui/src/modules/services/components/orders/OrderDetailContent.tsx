import { WithActions } from '~/components/Actions.tsx';
import { useOrderActions } from '@/services/hooks/orders/useOrderActions.tsx';
import type { OrderDetailsProps } from '@/services/types/orders.ts';
import { OrderFacts } from './OrderFacts.tsx';
import { OrderProgress } from './OrderProgress.tsx';

export const OrderDetailContent = ({ order }: OrderDetailsProps) => (
  <WithActions actions={useOrderActions(order)}>
    <OrderFacts order={order} />
    <OrderProgress order={order} />
  </WithActions>
);
