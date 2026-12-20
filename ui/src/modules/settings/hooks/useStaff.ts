import { orpc as core } from '@erxes/core-contract/client';
import { useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';
import { staffRows } from '@/settings/utils/staff.ts';

/** Core lists at most this many members a page. */
const PAGE = 100;

/** Settings › Staff's members, a page at a time, with where each works. */
export const useStaff = () => {
  const members = useInfiniteQuery(
    core.users.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ status: 'active', limit: PAGE, cursor }),
      initialPageParam: undefined,
      getNextPageParam: ({ pageInfo }) =>
        pageInfo.hasNextPage ? (pageInfo.endCursor ?? undefined) : undefined,
    }),
  );

  const pages = members.data?.pages ?? [];

  // Of each page, the members whose custom role works in every property.
  const everyProperty = useQueries({
    queries: pages.map((page) =>
      core.users.list.queryOptions({
        input: {
          permission: 'pms.property.all',
          ids: page.data.map((member) => member.id).join(','),
          limit: PAGE,
        },
      }),
    ),
  });

  const roles = useQuery(core.roles.list.queryOptions());
  const assignments = useQuery(orpc.staff.list.queryOptions());
  const properties = useQuery(orpc.property.list.queryOptions());
  const queries = [members, ...everyProperty, roles, assignments, properties];
  const error = queries.find((query) => query.error)?.error;
  // A page's members show once it is known which of them work everywhere, so "Show more" keeps the rows.
  const ready = pages.filter((_, index) => everyProperty[index]?.data);

  const loading =
    [members, roles, assignments, properties].some((query) => query.isPending) || !ready.length;

  const rows = staffRows(
    ready.flatMap((page) => page.data),
    assignments.data?.items ?? [],
    new Set(everyProperty.flatMap((query) => query.data?.data.map((user) => user.id) ?? [])),
    new Map(roles.data?.data.map((role) => [role.key, role.name])),
  );

  return { members, rows, properties: properties.data?.items ?? [], error, loading };
};
