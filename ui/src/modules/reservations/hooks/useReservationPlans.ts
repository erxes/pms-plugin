import { useQuery } from '@tanstack/react-query';
import type { ReservationDetail } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';

export const usePlans = (reservation: ReservationDetail) => {
  const input = { propertyId: reservation.propertyId };
  const types = useQuery(orpc.roomType.list.queryOptions({ input }));
  const plans = useQuery(orpc.ratePlan.list.queryOptions({ input }));

  const roomTypes = (types.data?.items ?? []).filter(
    (type) => type.status === 'active' || type.id === reservation.roomTypeId,
  );

  const ratePlans = (plans.data?.items ?? []).filter(
    (plan) => plan.status === 'active' || plan.id === reservation.ratePlanId,
  );

  return { roomTypes, ratePlans, loading: types.isPending || plans.isPending };
};
