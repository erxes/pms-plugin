import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

/** A property's room types and rate plans, which restrictions name by id. */
export const useRestrictionChoices = (propertyId: string) => {
  const input = { propertyId };
  const types = useQuery(orpc.roomType.list.queryOptions({ input }));
  const plans = useQuery(orpc.ratePlan.list.queryOptions({ input }));

  return {
    roomTypes: types.data?.items ?? [],
    ratePlans: plans.data?.items ?? [],
    loading: types.isPending || plans.isPending,
  };
};
