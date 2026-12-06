import { skipToken, useQuery } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { orpc } from '~/orpc.ts';
import { ORDER_REFRESH_MS } from '@/services/constants/orders.ts';
import { isOpen } from '@/services/utils/serviceOrder.ts';

export const useServiceOrder = (id: string) =>
  useQuery({
    ...orpc.serviceOrder.get.queryOptions({ input: { id } }),
    refetchInterval: ({ state: { data } }) =>
      data?.kitchenOutletId && isOpen(data) ? ORDER_REFRESH_MS : false,
  });

/**
 * Guests in the house at `propertyId`, for a service order; with `checkAt`, those at that
 * property, for a restaurant check, which restaurant staff may look up. Without a property
 * there is nobody to look up.
 */
export const useInHouseStays = (checkAt?: string, propertyId?: string) => {
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const input = { search: term || undefined };

  const inHouse = useQuery(
    checkAt
      ? orpc.check.inHouse.queryOptions({ input: { ...input, propertyId: checkAt } })
      : orpc.serviceOrder.inHouse.queryOptions({
          input: propertyId ? { ...input, propertyId } : skipToken,
        }),
  );

  const stays = inHouse.data ?? [];

  return { stays, setSearch, loading: inHouse.isPending, error: inHouse.error };
};
