import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';
import type { OrderRecord } from '@/maintenance/types/order.ts';

export const useCurrency = (order: OrderRecord) =>
  useQuery(orpc.property.get.queryOptions({ input: { id: order.propertyId } })).data?.currency;
