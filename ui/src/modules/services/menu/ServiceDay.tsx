import { addDays, dayIn, timeIn } from '@pms/api/dates';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { DetailSection } from '~/components/Panel.tsx';
import { RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useDurationText } from '@/services/ServiceHours.tsx';
import type { MenuLine } from './service.ts';

/**
 * One service's orders wanted on `day` at the property. The list filters by the database's
 * day, so it asks for the days around it and keeps those the property's own day holds.
 */
const useDayOrders = (serviceId: string, day: string) => {
  const filter = JSON.stringify({
    match: 'all',
    rules: [
      { path: 'subject.wantedAt', op: 'gte', value: addDays(day, -1) },
      { path: 'subject.wantedAt', op: 'lte', value: addDays(day, 1) },
    ],
  });

  const orders = useQuery(
    orpc.serviceOrder.list.queryOptions({ input: { serviceId, filter, limit: 200 } }),
  );

  const timed = (orders.data?.items ?? []).flatMap((order) =>
    order.wantedAt && dayIn(order.timezone, order.wantedAt) === day
      ? [{ order, time: timeIn(order.timezone, order.wantedAt) }]
      : [],
  );

  return { ...orders, timed: timed.toSorted((a, b) => a.time.localeCompare(b.time)) };
};

export const ServiceDay = ({ service, day }: { service: MenuLine; day: string }) => {
  const { t } = useTranslation('pms');
  const duration = useDurationText();
  const orders = useDayOrders(service.id, day);

  return (
    <DetailSection title={t('Orders')}>
      <RecordRows
        loading={orders.isPending}
        error={orders.error}
        empty={!orders.timed.length && t('No service orders for this day')}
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
