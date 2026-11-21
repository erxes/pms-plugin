import { useQuery } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { orpc } from '~/orpc.ts';

export const useServiceOrder = (id: string) =>
  useQuery(orpc.serviceOrder.get.queryOptions({ input: { id } }));

export const useInHouseStays = () => {
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const input = { search: term || undefined };
  const inHouse = useQuery(orpc.serviceOrder.inHouse.queryOptions({ input }));
  const stays = inHouse.data ?? [];

  return { stays, setSearch, loading: inHouse.isPending, error: inHouse.error };
};
