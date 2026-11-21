import { useQuery } from '@tanstack/react-query';
import type { Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';

export type MenuLine = Outputs['service']['list'][number];

export const useService = (id: string) =>
  useQuery(orpc.service.get.queryOptions({ input: { id } }));
