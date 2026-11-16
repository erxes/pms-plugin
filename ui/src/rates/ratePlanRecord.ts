import { useQuery } from '@tanstack/react-query';
import type { Outputs } from '../lib/api.ts';
import { orpc } from '../orpc.ts';

export type Plan = Outputs['ratePlan']['get'];

export const useRatePlan = (id: string) =>
  useQuery(orpc.ratePlan.get.queryOptions({ input: { id } }));
