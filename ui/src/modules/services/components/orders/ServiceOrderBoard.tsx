import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { DateTimeText, GuestName, Money } from '~/components/Cells.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { type BoardDrop, StatusBoard } from '~/components/StatusBoard.tsx';
import type { Inputs } from '~/lib/api.ts';
import { useAccess } from '~/lib/access.tsx';
import { orpc } from '~/orpc.ts';
import { ORDER_REFRESH_MS } from '@/services/constants/orders.ts';
import type { ServiceOrderRecord } from '@/services/types/orders.ts';
import { canCompleteOrder, orderName } from '@/services/utils/serviceOrder.ts';

/** The board's columns: an order's way from asked to delivered. Cancelled orders stay in the table. */
const COLUMNS = ['requested', 'accepted', 'ready', 'done'] as const;

type Column = (typeof COLUMNS)[number];

type Filters = Omit<Inputs['serviceOrder']['list'], 'statuses' | 'cursor'>;

const useDrop = () => {
  const { can } = useAccess();
  const accept = useMutation(orpc.serviceOrder.accept.mutationOptions());

  return (order: ServiceOrderRecord, to: Column): BoardDrop => {
    if (!can('pms.service.work')) return null;

    if (order.status === 'requested' && to === 'accepted')
      return accept.mutateAsync({ id: order.id });

    // Done charges the guest's folio, which the panel asks to confirm.
    if (canCompleteOrder(order) && to === 'done') return 'open';

    return null;
  };
};

const ServiceOrderCard = ({ row: order }: { row: ServiceOrderRecord }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <span className="truncate text-xs text-muted-foreground">
        {order.roomNumber && `${t('Room {{number}}', { number: order.roomNumber })} · `}
        <GuestName name={order.guestName} />
      </span>
      <div className="flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="min-w-0 truncate">
          {order.wantedAt && <DateTimeText value={order.wantedAt} timezone={order.timezone} />}
        </span>
        <span className="shrink-0">
          <Money amount={order.quantity * order.unitPrice} currency={order.currency} />
        </span>
      </div>
      {order.assigneeId && <MemberName id={order.assigneeId} plain />}
    </>
  );
};

/** Service orders as a board: drag an order from asked to accepted. */
export const ServiceOrderBoard = ({
  filters,
  enabled,
  onOpen,
}: {
  filters: Filters;
  enabled: boolean;
  onOpen: (id: string) => void;
}) => (
  <StatusBoard<ServiceOrderRecord, Column>
    statuses={COLUMNS}
    query={(status) =>
      orpc.serviceOrder.list.infiniteOptions({
        input: (cursor: string | undefined) => ({ ...filters, statuses: [status], cursor }),
        enabled,
        refetchInterval: ORDER_REFRESH_MS,
        initialPageParam: undefined,
        getNextPageParam: (page) => page.nextCursor ?? undefined,
      })
    }
    title={orderName}
    card={ServiceOrderCard}
    onOpen={(order) => onOpen(order.id)}
    onDrop={useDrop()}
  />
);
