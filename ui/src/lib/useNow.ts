import { useEffect, useState } from 'react';

const MINUTE_MS = 60_000;

/** The time now, a minute at a time, for a screen that updates as time passes. */
export const useNow = (every = MINUTE_MS) => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), every);

    return () => clearInterval(timer);
  }, [every]);

  return now;
};
