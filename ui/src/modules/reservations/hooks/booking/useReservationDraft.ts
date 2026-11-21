import { addDays } from '@pms/api/dates';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { GuestPick } from '@/guests/types/picker.ts';
import { useHotelToday, useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { given } from '@/reservations/utils/bookingDefaults.ts';
import { firstOffer, isBookable } from '@/reservations/utils/offerSelection.ts';
import type { Choice, Search } from '@/reservations/types/booking.ts';

export const useReservationDraft = (defaults: Record<string, unknown>) => {
  const customerId = given(defaults.customerId);
  const { property } = useProperty();
  const [chosenProperty, setProperty] = useState(given(defaults.propertyId));
  const propertyId = chosenProperty ?? property?.id;
  const today = useHotelToday(propertyId);
  const checkIn = given(defaults.checkIn) ?? today;

  const [search, setSearch] = useState<Search>({
    checkIn,
    checkOut: given(defaults.checkOut) ?? addDays(checkIn, 1),
    adults: 1,
    children: 0,
  });

  const [choice, setChoice] = useState<Choice | null>(null);
  const [guest, setGuest] = useState<GuestPick | undefined>(undefined);

  const booker = useQuery({
    ...orpc.guest.get.queryOptions({ input: { customerId: customerId ?? '' } }),
    enabled: customerId !== undefined,
  });

  const availability = useQuery({
    ...orpc.availability.search.queryOptions({
      input: { propertyId: propertyId ?? '', ...search },
    }),
    enabled: propertyId !== undefined && search.checkOut > search.checkIn,
  });

  const fallback: GuestPick = customerId
    ? { kind: 'existing', id: customerId, name: booker.data?.name ?? '' }
    : null;

  const reset = () => setChoice(null);

  return {
    propertyId,
    search,
    availability,
    choice: choice
      ? isBookable(availability.data, choice)
        ? choice
        : null
      : firstOffer(availability.data, given(defaults.roomTypeId)),
    guest: guest === undefined ? fallback : guest,
    setProperty: (id: string) => {
      setProperty(id);
      reset();
    },
    setSearch: (next: Search) => {
      setSearch(next);
      reset();
    },
    setChoice,
    setGuest,
  };
};
