import { useQuery } from '@tanstack/react-query';
import type { TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { Loaded } from '~/components/Panel.tsx';
import { AddRow, RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { ReservationDetail } from '~/lib/api.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useReservation } from '@/reservations/reservation.ts';
import { orderName } from './serviceOrder.ts';

const Orders = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const input = { reservationId: reservation.id, limit: 100 };
  const orders = useQuery(orpc.serviceOrder.list.queryOptions({ input }));
  const items = orders.data?.items ?? [];
  const inHouse = reservation.status === 'checked_in';

  return (
    <div className="flex flex-col gap-1 p-1">
      <RecordRows loading={orders.isPending} error={orders.error} empty={!items.length}>
        {items.map((order) => (
          <RecordRow
            key={order.id}
            contentType={RECORDS.serviceOrder.type}
            contentId={order.id}
            name={orderName(order)}
            amount={<Money amount={order.quantity * order.unitPrice} currency={order.currency} />}
            status={<StatusBadge status={order.status} />}
            date={<DateTimeText value={order.wantedAt ?? order.createdAt} />}
          />
        ))}
      </RecordRows>
      {can('pms.service.work') &&
        (inHouse ? (
          <AddRow
            recordType={RECORDS.serviceOrder.type}
            defaults={{ reservationId: reservation.id }}
          >
            {t('Order a service')}
          </AddRow>
        ) : (
          <p className="px-2 py-1 text-xs text-muted-foreground">
            {t('Services are ordered while the guest is checked in')}
          </p>
        ))}
    </div>
  );
};

export const ReservationServices = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useReservation(contentId)}>
    {(reservation) => <Orders reservation={reservation} />}
  </Loaded>
);
