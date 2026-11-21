import { orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';

/** The erxes product a service sells: it keeps the code, the category and the pictures. */
export const useServiceProduct = (productId: string) =>
  useQuery(core.products.get.queryOptions({ input: { id: productId } }));
