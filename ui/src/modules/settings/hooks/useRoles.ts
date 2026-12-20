import { orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';

/** The organisation's roles from core, built-in and its own; empty until they load. */
export const useRoles = () => useQuery(core.roles.list.queryOptions()).data?.data ?? [];
