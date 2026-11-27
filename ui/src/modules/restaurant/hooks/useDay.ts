import { useSearchParams } from 'react-router-dom';
import { z } from 'zod';

const DAY_QUERY = 'day';

const Day = z.iso.date();

/**
 * The day a restaurant page shows, kept in the address. Today is left out of it. A day that
 * is not a date falls back to today, as does a future one when `upToToday` is set.
 */
export const useDay = (today: string, { upToToday = false } = {}) => {
  const [params, setParams] = useSearchParams();
  const asked = Day.safeParse(params.get(DAY_QUERY));
  const day = asked.success && !(upToToday && asked.data > today) ? asked.data : today;

  const setDay = (next: string) =>
    setParams(
      (now) => {
        if (next === today) now.delete(DAY_QUERY);
        else now.set(DAY_QUERY, next);

        return now;
      },
      { replace: true },
    );

  return { day, today, setDay };
};
