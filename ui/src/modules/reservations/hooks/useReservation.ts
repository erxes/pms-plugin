import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

import { useAccess } from '~/lib/access.tsx';
import { refetchAtHoldChange } from '~/lib/holdChange.ts';
import type { ReservationDetail } from '~/lib/api.ts';
import { useHotelToday } from '~/lib/property.tsx';

export const useReservation = (id: string) =>
  useQuery({
    ...orpc.reservation.get.queryOptions({ input: { id } }),
    refetchInterval: refetchAtHoldChange,
  });

export const useAllowed = (reservation: ReservationDetail) => {
  const { can } = useAccess();
  const today = useHotelToday(reservation.propertyId);
  const open = reservation.status === 'pending' || reservation.status === 'confirmed';
  const manage = open && can('pms.reservation.manage');
  const inHouse = reservation.status === 'checked_in' && reservation.stay?.status === 'in_house';
  const stay = can('pms.stay.manage');

  const ended =
    reservation.status === 'checked_out' ||
    reservation.status === 'cancelled' ||
    reservation.status === 'no_show' ||
    (open && reservation.checkOut < today);

  const archived = reservation.archivedAt !== null;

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
    archive: !archived && ended && can('pms.reservation.manage'),
    restore: archived && can('pms.reservation.manage'),
    folio: can('pms.folio.view'),
    priceOverride: can('pms.reservation.price_override'),
  };
};
