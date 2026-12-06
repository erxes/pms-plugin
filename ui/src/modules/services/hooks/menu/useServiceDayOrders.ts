import { addDays, dayIn, timeIn } from '@pms/api/dates';
import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

/**
 * One service's orders wanted on `day` at its property. The list filters by the database's
 * day, so it asks for the days around it and keeps those the property's own day holds.
 */
export const useServiceDayOrders = (
  { id: serviceId, propertyId }: { id: string; propertyId: string },
  day: string,
) => {
  const filter = JSON.stringify({
    match: 'all',
    rules: [
      { path: 'subject.wantedAt', op: 'gte', value: addDays(day, -1) },
      { path: 'subject.wantedAt', op: 'lte', value: addDays(day, 1) },
    ],
  });

  const orders = useQuery(
    orpc.serviceOrder.list.queryOptions({ input: { propertyId, serviceId, filter, limit: 200 } }),
  );

  const timed = (orders.data?.items ?? []).flatMap((order) =>
    order.wantedAt && dayIn(order.timezone, order.wantedAt) === day
      ? [{ order, time: timeIn(order.timezone, order.wantedAt) }]
      : [],
  );

  return { ...orders, timed: timed.toSorted((a, b) => a.time.localeCompare(b.time)) };
};
