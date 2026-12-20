import { useEffect, useRef } from 'react';
import { type DayWindow, focusOf, shareOf } from '@/restaurant/components/bookings/bookingTime.ts';

/**
 * Scrolls the timeline to `focusOf` its day, an hour before it, once the day's bookings are in;
 * the member's own scrolling is left alone until the day changes.
 */
export const useDayFocus = (window: DayWindow, starts: Date[] | undefined) => {
  const box = useRef<HTMLDivElement>(null);
  const focused = useRef<number | null>(null);
  const day = window.from.getTime();

  useEffect(() => {
    const scroller = box.current;
    const track = scroller?.querySelector('[data-track]');

    if (!scroller || !track || !starts || focused.current === day) return;

    focused.current = day;

    const at = focusOf(window, starts, new Date());
    const hour = track.clientWidth / window.hours.length;

    scroller.scrollLeft = at ? shareOf(window, at) * track.clientWidth - hour : 0;
  });

  return box;
};
