import { useQuery } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { orpc } from '~/orpc.ts';

export const useServiceOrder = (id: string) =>
  useQuery(orpc.serviceOrder.get.queryOptions({ input: { id } }));

/**
 * Guests in the house, for a service order; with `checkAt`, those at that property, for a
 * restaurant check, which restaurant staff may look up.
 */
export const useInHouseStays = (checkAt?: string) => {
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const input = { search: term || undefined };

  const inHouse = useQuery(
    checkAt
      ? orpc.check.inHouse.queryOptions({ input: { ...input, propertyId: checkAt } })
      : orpc.serviceOrder.inHouse.queryOptions({ input }),
  );

  const stays = inHouse.data ?? [];

  return { stays, setSearch, loading: inHouse.isPending, error: inHouse.error };
};
