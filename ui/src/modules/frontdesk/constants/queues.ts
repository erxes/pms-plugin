import {
  IconArrowDownLeft,
  IconArrowUpRight,
  IconBed,
  IconClockExclamation,
} from '@tabler/icons-react';

// Each queue's name, empty title and hint are untranslated `pms` keys.

export const ARRIVALS = {
  key: 'arrivals',
  name: 'Arrivals',
  empty: 'No arrivals today',
  hint: 'Confirmed reservations due in today show here.',
  icon: IconArrowDownLeft,
} as const;

export const OVERDUE = {
  key: 'overdue',
  name: 'Overdue arrivals',
  empty: 'No overdue arrivals',
  hint: 'Guests due on an earlier day who never checked in show here.',
  icon: IconClockExclamation,
} as const;

const IN_HOUSE = {
  key: 'inHouse',
  name: 'In house',
  empty: 'Nobody in house',
  hint: 'Checked-in guests stay here until they check out.',
  icon: IconBed,
} as const;

export const DEPARTURES = {
  key: 'departures',
  name: 'Departures',
  empty: 'No departures today',
  hint: 'Guests due to check out today show here.',
  icon: IconArrowUpRight,
} as const;

/** The front desk's queues, in the order of its tabs. */
export const QUEUES = [ARRIVALS, OVERDUE, IN_HOUSE, DEPARTURES] as const;

export type Queue = (typeof QUEUES)[number];
