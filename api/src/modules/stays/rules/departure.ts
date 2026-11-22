import { addDays } from '#/lib/dates.ts';

/** The new check-out day, when a departure drops booked nights after the first. */
export const earlyDepartureDay = (
  { checkIn, checkOut }: { checkIn: string; checkOut: string },
  today: string,
) => {
  const firstMorning = addDays(checkIn, 1);
  const departure = today > firstMorning ? today : firstMorning;

  return departure < checkOut ? departure : null;
};
