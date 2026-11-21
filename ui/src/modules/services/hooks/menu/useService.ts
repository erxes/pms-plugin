import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

export const useService = (id: string) =>
  useQuery(orpc.service.get.queryOptions({ input: { id } }));
