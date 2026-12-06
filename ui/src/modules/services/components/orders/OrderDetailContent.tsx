import { WithActions } from '~/components/Actions.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { useOrderActions } from '@/services/hooks/orders/useOrderActions.tsx';
import type { OrderDetailsProps } from '@/services/types/orders.ts';
import { OrderFacts } from './OrderFacts.tsx';
import { OrderProgress } from './OrderProgress.tsx';

export const OrderDetailContent = ({ order }: OrderDetailsProps) => (
  <WithActions
    actions={useOrderActions(order)}
    top={
      <RecordNotes
        subject={{ type: 'service_order', id: order.id }}
        propertyId={order.propertyId}
      />
    }
  >
    <OrderFacts order={order} />
    <OrderProgress order={order} />
  </WithActions>
);
