import { TZDate } from '@date-fns/tz';
import type { InHouse, ServiceOrderRecord } from '@/services/types/orders.ts';

/** Read the desk's date and time in the property's time zone, independent of the browser. */
export const requestedStart = (local: string, timezone: string) => {
  const parts = new Date(`${local}Z`);

  const zoned = TZDate.tz(
    timezone,
    parts.getUTCFullYear(),
    parts.getUTCMonth(),
    parts.getUTCDate(),
    parts.getUTCHours(),
    parts.getUTCMinutes(),
  );

  return zoned.toISOString().slice(0, 16) === local ? new Date(zoned.getTime()) : null;
};

/** Staff still have work on it: it is neither done nor cancelled. */
export const isOpen = (order: Pick<ServiceOrderRecord, 'status'>) =>
  order.status !== 'done' && order.status !== 'cancelled';

export const canCompleteOrder = (order: Pick<ServiceOrderRecord, 'status' | 'kitchenOutletId'>) =>
  order.kitchenOutletId ? order.status === 'ready' : isOpen(order);

/** `Massage ×2`; one of a service is just its name. */
export const orderName = (order: Pick<ServiceOrderRecord, 'name' | 'quantity'>) =>
  order.quantity === 1 ? order.name : `${order.name} ×${order.quantity}`;

export const stayName = (stay: InHouse) =>
  [stay.roomNumber, stay.guestName ?? stay.customerName, stay.number].filter(Boolean).join(' · ');
