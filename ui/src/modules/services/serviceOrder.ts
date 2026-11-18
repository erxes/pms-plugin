import { useQuery } from '@tanstack/react-query';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';

export type ServiceOrderRecord = Outputs['serviceOrder']['get'];

export type MenuLine = Outputs['service']['list'][number];

export const SERVICE_ORDER_STATUSES = [
  'requested',
  'accepted',
  'done',
  'cancelled',
] as const satisfies NonNullable<Inputs['serviceOrder']['list']['statuses']>;

export const ORDER_CHANNELS = ['guest', 'desk'] as const;

export const useServiceOrder = (id: string) =>
  useQuery(orpc.serviceOrder.get.queryOptions({ input: { id } }));

/** Staff still have work on it: it is neither done nor cancelled. */
export const isOpen = (order: Pick<ServiceOrderRecord, 'status'>) =>
  order.status === 'requested' || order.status === 'accepted';

/** `Massage ×2`; one of a service is just its name. */
export const orderName = (order: Pick<ServiceOrderRecord, 'name' | 'quantity'>) =>
  order.quantity === 1 ? order.name : `${order.name} ×${order.quantity}`;
