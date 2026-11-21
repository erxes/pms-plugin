import type { TRecordSlotProps } from 'erxes-ui';
import { OrderRows } from './OrderRows.tsx';
import { TabBody } from '~/components/TabBody.tsx';

/** Who ordered a service: its orders, newest first, by room and guest. */
export const ServiceOrdersOf = ({ contentId }: TRecordSlotProps) => (
  <TabBody>
    <OrderRows
      of={{ serviceId: contentId }}
      nameOf={(order) =>
        [order.roomNumber, order.guestName, `×${order.quantity}`].filter(Boolean).join(' · ')
      }
    />
  </TabBody>
);
