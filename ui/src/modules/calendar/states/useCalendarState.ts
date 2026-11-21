import { addDays } from '@pms/api/dates';
import { useState } from 'react';
import { hotelDay } from '~/lib/format.ts';

export const useCalendarState = (timezone: string) => {
  const today = hotelDay(timezone);
  const [from, setFrom] = useState(today);
  const [days, setDays] = useState(14);
  const [type, setType] = useState('all');
  const to = addDays(from, days);

  return { today, from, to, days, type, setFrom, setDays, setType };
};
