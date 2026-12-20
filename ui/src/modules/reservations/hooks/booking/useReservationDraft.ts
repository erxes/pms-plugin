import { addDays } from '@pms/api/dates';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { GuestPick } from '@/guests/types/picker.ts';
import { useHotelToday } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { refetchAtHoldChange } from '~/lib/holdChange.ts';
import { given } from '@/reservations/utils/bookingDefaults.ts';
import { firstOffer, isBookable } from '@/reservations/utils/offerSelection.ts';
import type { Choice, Opened, Search } from '@/reservations/types/booking.ts';

export const useReservationDraft = (defaults: Record<string, unknown>, propertyId: string) => {
  const customerId = given(defaults.customerId);
  const today = useHotelToday(propertyId);
  const checkIn = given(defaults.checkIn) ?? today;

  const [search, setSearch] = useState<Search>({
    checkIn,
    checkOut: given(defaults.checkOut) ?? addDays(checkIn, 1),
    adults: 1,
    children: 0,
  });

  const [opened, setOpened] = useState<Opened | null>(null);
  const [guest, setGuest] = useState<GuestPick | undefined>(undefined);

  const booker = useQuery({
    ...orpc.guest.get.queryOptions({ input: { customerId: customerId ?? '' } }),
    enabled: customerId !== undefined,
  });

  const availability = useQuery({
    ...orpc.availability.search.queryOptions({
      input: { propertyId, ...search },
    }),
    enabled: search.checkOut > search.checkIn,
    refetchInterval: refetchAtHoldChange,
  });

  const fallback: GuestPick = customerId
    ? { kind: 'existing', id: customerId, name: booker.data?.name ?? '' }
    : null;

  // One choice: the room type open is the one booked, and new dates keep it, so the rooms offered
  // and the reservation made follow what the desk sees. Until the desk opens one, the cheapest.
  const open: Opened | null = opened ?? firstOffer(availability.data, given(defaults.roomTypeId));

  const chosen = open?.ratePlanId
    ? { roomTypeId: open.roomTypeId, ratePlanId: open.ratePlanId }
    : null;

  // A type opened without a rate, or whose rate the dates no longer sell, takes its cheapest.
  const choice: Choice | null =
    chosen && isBookable(availability.data, chosen)
      ? chosen
      : open && firstOffer(availability.data, open.roomTypeId);

  return {
    search,
    availability,
    roomTypeId: open?.roomTypeId,
    choice,
    guest: guest === undefined ? fallback : guest,
    setSearch,
    openRoomType: (roomTypeId: string) => setOpened({ roomTypeId }),
    setChoice: setOpened,
    setGuest,
  };
};
