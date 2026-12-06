import { IconChecklist } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { DetailSection } from '~/components/Panel.tsx';
import { RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { RECORDS } from '~/lib/records.ts';
import { useDurationText } from '@/services/hooks/menu/useServiceHoursText.ts';
import { useServiceDayOrders } from '@/services/hooks/menu/useServiceDayOrders.ts';
import type { MenuLine } from '@/services/types/menu.ts';

export const ServiceDay = ({
  service,
  day,
}: {
  service: Pick<MenuLine, 'id' | 'propertyId' | 'durationMinutes'>;
  day: string;
}) => {
  const { t } = useTranslation('pms');
  const duration = useDurationText();
  const orders = useServiceDayOrders(service, day);

  return (
    <DetailSection title={t('Orders')}>
      <RecordRows
        loading={orders.isPending}
        error={orders.error}
        empty={!orders.timed.length && t('No service orders for this day')}
        icon={IconChecklist}
        hint={t('service-day-empty-hint', 'Orders booked for this day show here by time.')}
      >
        {orders.timed.map(({ order, time }) => (
          <RecordRow
            key={order.id}
            contentType={RECORDS.serviceOrder.type}
            contentId={order.id}
            name={[time, order.roomNumber, order.guestName].filter(Boolean).join(' · ')}
            amount={<Money amount={order.quantity * order.unitPrice} currency={order.currency} />}
            status={<StatusBadge status={order.status} />}
            date={duration(order.durationMinutes ?? service.durationMinutes)}
          />
        ))}
      </RecordRows>
    </DetailSection>
  );
};
