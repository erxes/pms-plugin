import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

export const useRatePlan = (id: string) =>
  useQuery(orpc.ratePlan.get.queryOptions({ input: { id } }));
