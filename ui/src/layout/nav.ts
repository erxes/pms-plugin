import {
  IconBed,
  IconBedFlat,
  IconBellRinging,
  IconBuildingCottage,
  IconCalendar,
  IconCalendarEvent,
  IconChartBar,
  IconChecklist,
  IconDoor,
  IconLayoutDashboard,
  IconListDetails,
  IconReceipt,
  IconSparkles,
  IconTag,
  IconTool,
  IconUsers,
  type Icon,
} from '@tabler/icons-react';
import type { Need } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';

type Count = keyof Outputs['waiting']['counts'];

export interface NavLink {
  /** The page's name, for its breadcrumb and the no-access notice. */
  name: string;
  /** A shorter name for the row under its fold, when the fold already says the rest. */
  short?: string;
  path: string;
  icon: Icon;
  action: Need;
  /** The number of things waiting on this page, from `waiting.counts`. */
  count?: Count;
}

/** A row that folds open to related pages, as core's Contacts › Leads does. */
export interface NavFold {
  fold: string;
  name: string;
  icon: Icon;
  links: NavLink[];
}

const DESK: Need = ['pms.reservation.view', 'pms.property.view'];

/** The sidebar, top to bottom: the day's work first, setting up the hotel last. */
export const NAV_ENTRIES: (NavLink | NavFold)[] = [
  { name: 'Overview', path: 'overview', icon: IconLayoutDashboard, action: 'pms.property.view' },
  { name: 'Front desk', path: 'front-desk', icon: IconDoor, action: DESK, count: 'frontDesk' },
  { name: 'Calendar', path: 'calendar', icon: IconCalendar, action: DESK },
  { name: 'Reservations', path: 'reservations', icon: IconCalendarEvent, action: DESK },
  { name: 'Guests', path: 'guests', icon: IconUsers, action: 'pms.guest.view' },
  {
    name: 'Housekeeping',
    path: 'housekeeping',
    icon: IconSparkles,
    action: 'pms.housekeeping.view',
    count: 'housekeeping',
  },
  {
    name: 'Maintenance',
    path: 'maintenance',
    icon: IconTool,
    action: 'pms.maintenance.view',
    count: 'maintenance',
  },
  {
    fold: 'services',
    name: 'Guest services',
    icon: IconBellRinging,
    links: [
      {
        name: 'Service orders',
        short: 'Requests',
        path: 'service-orders',
        icon: IconChecklist,
        action: 'pms.service.view',
        count: 'serviceOrders',
      },
      {
        name: 'Services',
        path: 'services',
        icon: IconListDetails,
        action: 'pms.service.view',
      },
    ],
  },
  { name: 'Folios', path: 'folios', icon: IconReceipt, action: 'pms.folio.view' },
  { name: 'Reports', path: 'reports', icon: IconChartBar, action: 'pms.report.view' },
  {
    fold: 'rooms',
    name: 'Rooms and rates',
    icon: IconBuildingCottage,
    links: [
      { name: 'Room types', path: 'room-types', icon: IconBedFlat, action: 'pms.property.view' },
      { name: 'Rooms', path: 'rooms', icon: IconBed, action: 'pms.property.view' },
      { name: 'Rates', path: 'rates', icon: IconTag, action: 'pms.property.view' },
    ],
  },
];

/** Every page the sidebar opens, folded ones included, in the sidebar's order. */
export const NAV: NavLink[] = NAV_ENTRIES.flatMap((entry) =>
  'fold' in entry ? entry.links : [entry],
);
