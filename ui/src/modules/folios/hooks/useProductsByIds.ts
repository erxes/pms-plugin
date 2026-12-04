import { orpc as core } from '@erxes/core-contract/client';
import { useQueries } from '@tanstack/react-query';

export const useProductsByIds = (ids: string[]) => {
  const size = 50;
  const keys = [...new Set(ids)].toSorted();

  const queries = useQueries({
    queries: Array.from({ length: Math.ceil(keys.length / size) }, (_, page) =>
      core.products.lookup.queryOptions({
        input: { ids: keys.slice(page * size, (page + 1) * size).join(',') },
      }),
    ),
  });

  return new Map(
    queries.flatMap(({ data }) =>
      (data?.data ?? []).map((product) => [product.id, product] as const),
    ),
  );
};
