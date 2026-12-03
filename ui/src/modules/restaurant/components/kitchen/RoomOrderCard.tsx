import { useMutation } from '@tanstack/react-query';
import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '~/components/Cells.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import type { KitchenRoomOrder } from '@/restaurant/types.ts';

const RoomOrderAction = ({ order, outletId }: { order: KitchenRoomOrder; outletId: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const mark = useMutation(orpc.kitchen.markRoomOrder.mutationOptions(useAfterChange()));

  if (order.status === 'ready') {
    return can('pms.service.view') ? (
      <Button
        variant="secondary"
        className="w-full"
        onClick={() =>
          open({
            contentType: RECORDS.serviceOrder.type,
            contentId: order.id,
          })
        }
      >
        {t('Open service order')}
      </Button>
    ) : null;
  }

  const status = order.status === 'requested' ? 'accepted' : 'ready';

  return (
    <Button
      className="w-full"
      disabled={mark.isPending || !can('pms.kitchen.work')}
      onClick={() => mark.mutate({ outletId, id: order.id, status })}
    >
      {status === 'accepted' ? t('Start cooking') : t('Mark ready for delivery')}
    </Button>
  );
};

export const RoomOrderCard = ({
  order,
  outletId,
  timezone,
}: {
  order: KitchenRoomOrder;
  outletId: string;
  timezone: string;
}) => {
  const { t } = useTranslation('pms');

  const room = order.roomNumber
    ? t('Room {{number}}', { number: order.roomNumber })
    : order.reservationNumber;

  return (
    <article
      aria-label={room}
      className="flex flex-col gap-2 rounded-lg border border-t-4 bg-background p-3 shadow-xs"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">{room}</h2>
          <p className="text-xs text-muted-foreground">
            {t('Room service')} · {order.reservationNumber}
          </p>
        </div>
        <StatusBadge status={order.status} />
      </div>
      <p className="text-sm font-medium wrap-anywhere">
        {order.quantity} × {order.name}
      </p>
      {order.note && <p className="text-sm text-warning-text wrap-anywhere">{order.note}</p>}
      <p className="text-xs text-muted-foreground">
        {order.wantedAt ? t('Requested start') : t('Ordered')}{' '}
        <DateTimeText value={order.wantedAt ?? order.createdAt} timezone={timezone} />
      </p>
      <RoomOrderAction order={order} outletId={outletId} />
    </article>
  );
};
