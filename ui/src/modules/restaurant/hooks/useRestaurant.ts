import { ORPCError } from '@orpc/client';
import { orpc as core } from '@erxes/core-contract/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { Outlet, OutletItem, SaveMenuItem } from '@/restaurant/types.ts';

/** Other waiters and the kitchen change checks too, so the floor is read again now and then. */
const FLOOR_REFRESH_MS = 10_000;

export const useCheck = (id: string) => {
  const { can, loading, readOnly } = useAccess();
  const procedure = !readOnly && can('pms.check.work') ? orpc.check.review : orpc.check.get;

  return useQuery(procedure.queryOptions({ input: { id }, enabled: Boolean(id) && !loading }));
};

export const useRefreshChangedPrice = () => {
  const queryClient = useQueryClient();

  return {
    onSettled: (_result: unknown, error: unknown) => {
      if (error instanceof ORPCError && error.code === 'PRICE_CHANGED') {
        void queryClient.invalidateQueries({
          queryKey: orpc.check.key(),
        });
      }
    },
  };
};

export const useOutlet = (id: string) =>
  useQuery(orpc.outlet.get.queryOptions({ input: { id }, enabled: Boolean(id) }));

export const useTables = (outletId: string) =>
  useQuery(orpc.outlet.tables.queryOptions({ input: { outletId }, enabled: Boolean(outletId) }));

/** The halls of an outlet, which its property names. */
export const useHalls = ({ id, propertyId }: Pick<Outlet, 'id' | 'propertyId'>) =>
  useQuery(orpc.outlet.halls.queryOptions({ input: { propertyId, outletId: id } }));

export const useMenu = (outletId: string, selling?: boolean) =>
  useQuery(
    orpc.outlet.items.queryOptions({
      input: { outletId, active: selling, selling },
      enabled: Boolean(outletId),
    }),
  );

/**
 * How many of a goods line the outlet can still sell; undefined for a dish, a service, or while
 * erxes does not say. Then the till sells on, and the API refuses what it must.
 */
export type LeftOf = (itemId: string | null) => number | undefined;

export const isSoldOut = (left: number | undefined) => left !== undefined && left < 1;

/** Read again on a timer: another till, a guest's QR order or Accounting moves the same goods. */
export const useStockLeft = (outletId: string): LeftOf => {
  const stock = useQuery({
    ...orpc.outlet.stock.queryOptions({ input: { outletId }, enabled: Boolean(outletId) }),
    refetchInterval: FLOOR_REFRESH_MS,
  });

  const left = new Map(
    stock.isError ? [] : stock.data?.map((line) => [line.itemId, line.left] as const),
  );

  return (itemId) => (itemId ? left.get(itemId) : undefined);
};

export const useMenuItem = (id: string) =>
  useQuery(orpc.outlet.getItem.queryOptions({ input: { id } }));

/** The outlet's open checks, read again as the floor changes. */
export const useOpenChecks = ({ id, propertyId }: Pick<Outlet, 'id' | 'propertyId'>) =>
  useQuery({
    ...orpc.check.list.queryOptions({
      input: { propertyId, outletId: id, statuses: ['open'], limit: 200 },
    }),
    refetchInterval: FLOOR_REFRESH_MS,
  });

/** erxes' product categories, to name and group the menu's. */
export const useCategories = () => useQuery(core.productCategories.list.queryOptions());

/** Saves the fields a section changed, at once; null for a member who may not change the menu. */
export const useSaveMenuItem = (item: Pick<OutletItem, 'id' | 'productId'>): SaveMenuItem => {
  const { can } = useAccess();
  const queryClient = useQueryClient();

  // The code, category and pictures are read from erxes, so they are read again.
  const update = useMutation(
    orpc.outlet.updateItem.mutationOptions({
      ...useAfterChange(
        () => void queryClient.invalidateQueries({ queryKey: core.products.key() }),
      ),
      // Each image save replaces the list, so send saves for the same product in order.
      scope: { id: `pms-menu-product-${item.productId}` },
    }),
  );

  return can('pms.outlet.manage')
    ? (fields, onFailed) => update.mutate({ id: item.id, ...fields }, { onError: onFailed })
    : null;
};
