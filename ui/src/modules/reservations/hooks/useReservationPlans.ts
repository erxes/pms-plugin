import { useQuery } from '@tanstack/react-query';
import type { ReservationDetail } from '~/lib/api.ts';
import { refetchAtHoldChange } from '~/lib/holdChange.ts';
import type { StayDraft } from '@/reservations/types/changes.ts';
import { typesWithRoomOf } from '@/reservations/utils/options.ts';
import { orpc } from '~/orpc.ts';

export const usePlans = (reservation: ReservationDetail, stay: StayDraft) => {
  const input = { propertyId: reservation.propertyId };
  const types = useQuery(orpc.roomType.list.queryOptions({ input }));

  // Rooms left for the stay as typed, counting the reservation's own room as free.
  const left = useQuery({
    ...orpc.availability.search.queryOptions({
      input: {
        propertyId: reservation.propertyId,
        checkIn: stay.from,
        checkOut: stay.to,
        adults: stay.adults,
        children: stay.children,
        exceptReservationId: reservation.id,
      },
    }),
    enabled: stay.to > stay.from,
    refetchInterval: refetchAtHoldChange,
  });

  const plans = useQuery(orpc.ratePlan.list.queryOptions({ input }));

  const roomTypes = typesWithRoomOf(
    (types.data?.items ?? []).filter(
      (type) => type.status === 'active' || type.id === reservation.roomTypeId,
    ),
    left.data?.items,
    reservation.roomTypeId,
  );

  const ratePlans = (plans.data?.items ?? []).filter(
    (plan) => plan.status === 'active' || plan.id === reservation.ratePlanId,
  );

  return { roomTypes, ratePlans, loading: types.isPending || plans.isPending };
};
