import { isApiError, orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { PLUGIN } from '~/orpc.ts';

export const usePermissionCatalogue = () => {
  const catalogue = useQuery(
    core.roles.permissions.queryOptions({
      staleTime: 60_000,
      select: ({ data }) => data.filter((permission) => permission.source === PLUGIN),
    }),
  );

  const roles = useQuery(core.roles.list.queryOptions({ staleTime: 60_000, retry: false }));
  const refused = isApiError(roles.error, 'NOT_ALLOWED');
  const error = catalogue.error ?? (refused ? null : roles.error);

  return { permissions: catalogue.data, roles: roles.data?.data, refused, error };
};
