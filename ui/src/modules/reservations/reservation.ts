import { useQuery } from '@tanstack/react-query';
import type { TRecordContacts } from 'erxes-ui';
import { useAccess } from '~/lib/access.tsx';
import type { ReservationDetail } from '~/lib/api.ts';
import { useHotelToday } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';

export const useReservation = (id: string) =>
  useQuery(orpc.reservation.get.queryOptions({ input: { id } }));

export const reservationContacts = (id: string) => ({
  queryKey: [...orpc.reservation.get.queryKey({ input: { id } }), 'contacts'],
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<TRecordContacts> => {
    const reservation = await orpc.reservation.get.call({ id }, { signal });
    const ids = reservation.guests.map((guest) => guest.customerId);

    if (reservation.customerId) ids.unshift(reservation.customerId);

    return { customerIds: [...new Set(ids)], companyIds: [] };
  },
});

export const useAllowed = (reservation: ReservationDetail) => {
  const { can } = useAccess();
  const today = useHotelToday(reservation.propertyId);
  const open = reservation.status === 'pending' || reservation.status === 'confirmed';
  const manage = open && can('pms.reservation.manage');
  const inHouse = reservation.status === 'checked_in' && reservation.stay?.status === 'in_house';
  const stay = can('pms.stay.manage');

  return {
    confirm:
      reservation.status === 'pending' &&
      today < reservation.checkOut &&
      can('pms.reservation.confirm'),
    manage,
    clearRoom: manage && reservation.roomId !== null,
    cancel: open && can('pms.reservation.cancel'),
    noShow:
      reservation.status === 'confirmed' &&
      reservation.checkIn <= today &&
      can('pms.reservation.cancel'),
    checkIn:
      stay &&
      reservation.status === 'confirmed' &&
      reservation.checkIn <= today &&
      today < reservation.checkOut,
    inHouse: stay && inHouse,
    guests: can('pms.reservation.manage'),
    folio: can('pms.folio.view'),
    priceOverride: can('pms.reservation.price_override'),
  };
};
