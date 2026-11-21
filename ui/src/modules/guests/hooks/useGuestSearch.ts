import { useQuery } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { orpc } from '~/orpc.ts';

export const useGuestSearch = () => {
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const input = { search: term || undefined, limit: 20 };
  const guests = useQuery(orpc.guest.list.queryOptions({ input }));
  const items = guests.data?.items ?? [];

  return { guests, items, setSearch };
};
