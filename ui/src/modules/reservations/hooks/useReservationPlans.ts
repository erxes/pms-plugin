import { useQuery } from '@tanstack/react-query';
import type { DayRange } from '~/components/DateRows.tsx';
import type { ReservationDetail } from '~/lib/api.ts';
import { typesWithRoomOf } from '@/reservations/utils/options.ts';
import { orpc } from '~/orpc.ts';

export const usePlans = (reservation: ReservationDetail, dates: DayRange) => {
  const input = { propertyId: reservation.propertyId };
  const types = useQuery(orpc.roomType.list.queryOptions({ input }));

  // Rooms left for the new dates, counting the reservation's own room as free.
  const left = useQuery({
    ...orpc.availability.search.queryOptions({
      input: {
        propertyId: reservation.propertyId,
        checkIn: dates.from,
        checkOut: dates.to,
        adults: reservation.adults,
        children: reservation.children,
        exceptReservationId: reservation.id,
      },
    }),
    enabled: dates.to > dates.from,
  });

  const plans = useQuery(orpc.ratePlan.list.queryOptions({ input }));

  const roomTypes = typesWithRoomOf(
    (types.data?.items ?? []).filter(
      (type) => type.status === 'active' || type.id === reservation.roomTypeId,
    ),
    left.data?.items,
  );

  const ratePlans = (plans.data?.items ?? []).filter(
    (plan) => plan.status === 'active' || plan.id === reservation.ratePlanId,
  );

  return { roomTypes, ratePlans, loading: types.isPending || plans.isPending };
};
