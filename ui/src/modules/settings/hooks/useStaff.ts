import { orpc as core } from '@erxes/core-contract/client';
import { useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';
import { staffRows } from '@/settings/utils/staff.ts';

/** Core lists at most this many members a page. */
const PAGE = 100;

/** The PMS roles, presets and the organisation's own. */
export const useRoles = () => useQuery(orpc.role.list.queryOptions());

/** Every property's outlets, each with its property. */
export const useOutlets = (propertyIds: string[]) => {
  const outlets = useQueries({
    queries: propertyIds.map((propertyId) =>
      orpc.outlet.list.queryOptions({ input: { propertyId } }),
    ),
  });

  return {
    items: outlets.flatMap((query) => query.data ?? []),
    /** Every property's outlets are here, so none is missing from `items`. */
    known: outlets.every((query) => query.data !== undefined),
    pending: outlets.some((query) => query.isPending),
    error: outlets.find((query) => query.error)?.error ?? null,
  };
};

/** Settings › Staff's members, a page at a time, with where PMS lets each work. */
export const useStaff = () => {
  const members = useInfiniteQuery(
    core.users.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ status: 'active', limit: PAGE, cursor }),
      initialPageParam: undefined,
      getNextPageParam: ({ pageInfo }) =>
        pageInfo.hasNextPage ? (pageInfo.endCursor ?? undefined) : undefined,
    }),
  );

  const roles = useRoles();
  const assignments = useQuery(orpc.staff.list.queryOptions());
  const properties = useQuery(orpc.property.list.queryOptions());
  const all = properties.data?.items ?? [];
  const outlets = useOutlets(all.map((property) => property.id));
  const queries = [members, roles, assignments, properties];

  const rows = staffRows(
    members.data?.pages.flatMap((page) => page.data) ?? [],
    assignments.data?.items ?? [],
    assignments.data?.waiting ?? [],
    {
      roles: new Map(roles.data?.items.map((role) => [role.id, role.name])),
      properties: new Map(all.map((property) => [property.id, property.name])),
      outlets: new Map(outlets.items.map((outlet) => [outlet.id, outlet.name])),
    },
  );

  return {
    members,
    rows,
    error: queries.find((query) => query.error)?.error ?? outlets.error,
    loading: queries.some((query) => query.isPending) || outlets.pending,
  };
};
