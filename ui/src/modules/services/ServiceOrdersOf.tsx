import type { TRecordSlotProps } from 'erxes-ui';
import { OrderRows } from './OrderRows.tsx';

/** Who ordered a service: its orders, newest first, by room and guest. */
export const ServiceOrdersOf = ({ contentId }: TRecordSlotProps) => (
  <div className="flex flex-col gap-1 p-1">
    <OrderRows
      of={{ serviceId: contentId }}
      nameOf={(order) =>
        [order.roomNumber, order.guestName, `×${order.quantity}`].filter(Boolean).join(' · ')
      }
    />
  </div>
);
