import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { DayText, Stay } from '~/components/Cells.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { type BoardDrop, StatusBoard } from '~/components/StatusBoard.tsx';
import type { Inputs, Order } from '~/lib/api.ts';
import { useLabel } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';

/** The board's columns: an order's way from reported to closed. Cancelled orders stay in the table. */
const COLUMNS = ['open', 'in_progress', 'completed', 'closed'] as const;

type Column = (typeof COLUMNS)[number];

type Filters = Omit<Inputs['maintenance']['list'], 'statuses' | 'cursor'>;

const useDrop = () => {
  const start = useMutation(orpc.maintenance.start.mutationOptions());

  return (order: Order, to: Column): BoardDrop => {
    const active = order.status === 'open' || order.status === 'in_progress';

    if (order.status === 'open' && to === 'in_progress') return start.mutateAsync({ id: order.id });

    // Completing asks for the resolution and cost, and closing releases the room: the panel does both.
    if ((active && to === 'completed') || (order.status === 'completed' && to === 'closed'))
      return 'open';

    return null;
  };
};

const OrderCard = ({ row: order }: { row: Order }) => {
  const valueName = useLabel();

  return (
    <>
      <span className="line-clamp-2 text-sm">{order.description}</span>
      <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">{valueName(order.category)}</span>
        {order.priority !== 'normal' && <StatusBadge status={order.priority} />}
      </div>
      <div className="flex min-w-0 text-xs text-muted-foreground">
        <MemberName id={order.assigneeId} plain />
      </div>
      {(order.plannedStart || order.plannedEnd) && (
        <span className="text-xs text-muted-foreground">
          {order.plannedStart && order.plannedEnd && order.plannedStart !== order.plannedEnd ? (
            <Stay checkIn={order.plannedStart} checkOut={order.plannedEnd} />
          ) : (
            <DayText value={order.plannedStart ?? order.plannedEnd} />
          )}
        </span>
      )}
    </>
  );
};

/** Maintenance as a board: drag an order from reported to done. */
export const OrderBoard = ({
  filters,
  enabled,
  onOpen,
}: {
  filters: Filters;
  enabled: boolean;
  onOpen: (id: string) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <StatusBoard<Order, Column>
      statuses={COLUMNS}
      query={(status) =>
        orpc.maintenance.list.infiniteOptions({
          input: (cursor: string | undefined) => ({ ...filters, statuses: [status], cursor }),
          enabled,
          initialPageParam: undefined,
          getNextPageParam: (page) => page.nextCursor ?? undefined,
        })
      }
      title={(order) =>
        order.roomNumber ? t('Room {{number}}', { number: order.roomNumber }) : order.number
      }
      card={OrderCard}
      onOpen={(order) => onOpen(order.id)}
      onDrop={useDrop()}
    />
  );
};
