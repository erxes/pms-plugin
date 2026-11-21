import { orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';

export const useProductSearch = (hidden: string[]) => {
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const input = { search: term || undefined, all: true, limit: 20 };
  const products = useQuery(core.products.list.queryOptions({ input }));
  const items = (products.data?.data ?? []).filter((product) => !hidden.includes(product.id));

  return { products, items, setSearch };
};
