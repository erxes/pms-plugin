import { addDays } from '@pms/api/dates';
import type { BookableStay, Search } from '@/reservations/types/booking.ts';

export const given = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

export const calendarRoom = (
  defaults: Record<string, unknown>,
  stay: BookableStay,
  search: Search,
) => {
  const checkIn = given(defaults.checkIn);
  const checkOut = checkIn && (given(defaults.checkOut) ?? addDays(checkIn, 1));

  return stay.propertyId === defaults.propertyId &&
    stay.choice.roomTypeId === defaults.roomTypeId &&
    search.checkIn === checkIn &&
    search.checkOut === checkOut
    ? given(defaults.roomId)
    : undefined;
};
