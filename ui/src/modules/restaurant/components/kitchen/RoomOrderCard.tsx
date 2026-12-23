import { useMutation } from '@tanstack/react-query';
import { Button, Card, useOpenRecord } from 'erxes-ui';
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
    <article aria-label={room} className="min-w-0">
      <Card className="flex h-full flex-col overflow-hidden">
        <header className="flex items-start justify-between gap-2 border-b px-4 py-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-base font-semibold wrap-anywhere">{room}</h2>
            <p className="text-xs text-muted-foreground">
              {t('Room service')} · {order.reservationNumber}
            </p>
          </div>
          <StatusBadge status={order.status} />
        </header>
        <div className="flex flex-col gap-2 px-4 py-3">
          <p className="text-sm font-medium wrap-anywhere">
            {order.quantity} × {order.name}
          </p>
          {order.note && <p className="text-sm text-warning-text wrap-anywhere">{order.note}</p>}
          <p className="text-xs text-muted-foreground">
            {order.wantedAt ? t('Requested start') : t('Ordered')}{' '}
            <DateTimeText value={order.wantedAt ?? order.createdAt} timezone={timezone} />
          </p>
          <RoomOrderAction order={order} outletId={outletId} />
        </div>
      </Card>
    </article>
  );
};
