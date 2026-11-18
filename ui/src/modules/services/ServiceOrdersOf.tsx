import { useQuery } from '@tanstack/react-query';
import type { TRecordSlotProps } from 'erxes-ui';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

/** Who ordered a service: its orders, newest first, by room and guest. */
export const ServiceOrdersOf = ({ contentId }: TRecordSlotProps) => {
  const input = { serviceId: contentId, limit: 100 };
  const orders = useQuery(orpc.serviceOrder.list.queryOptions({ input }));
  const items = orders.data?.items ?? [];

  return (
    <div className="flex flex-col gap-1 p-1">
      <RecordRows loading={orders.isPending} error={orders.error} empty={!items.length}>
        {items.map((order) => (
          <RecordRow
            key={order.id}
            contentType={RECORDS.serviceOrder.type}
            contentId={order.id}
            name={[order.roomNumber, order.guestName, `×${order.quantity}`]
              .filter(Boolean)
              .join(' · ')}
            amount={<Money amount={order.quantity * order.unitPrice} currency={order.currency} />}
            status={<StatusBadge status={order.status} />}
            date={<DateTimeText value={order.wantedAt ?? order.createdAt} />}
          />
        ))}
      </RecordRows>
    </div>
  );
};
