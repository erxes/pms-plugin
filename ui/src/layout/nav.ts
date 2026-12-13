import {
  IconBellRinging,
  IconBriefcase,
  IconBus,
  IconCalendar,
  IconCashRegister,
  IconChartPie,
  IconFlame,
  IconCalendarEvent,
  IconChecklist,
  IconCalendarTime,
  IconCash,
  IconChartBar,
  IconChefHat,
  IconDoor,
  IconFileCertificate,
  IconLayoutDashboard,
  IconMap2,
  IconNews,
  IconPlugConnected,
  IconReceipt,
  IconReceipt2,
  IconSchool,
  IconSparkles,
  IconTool,
  IconToolsKitchen2,
  IconUsers,
  type Icon,
} from '@tabler/icons-react';
import { MY_ROOMS_ACCESS, SHIFTS_ACCESS, type Need } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';

type Count = keyof Outputs['waiting']['counts'];

export interface NavLink {
  /** The page's name, for its breadcrumb and the no-access notice. */
  name: string;
  path: string;
  icon: Icon;
  action: Need;
  /** The number of things waiting on this page, from `waiting.counts`. */
  count?: Count;
  /** The property setting that turns the page on; hidden while it is off. */
  setting?: 'cashShifts';
  /** Locked, with a lock for its icon, until the hotel's MTO membership is active. */
  mtoMember?: true;
}

/** A row that folds open to related pages, as core's Contacts › Leads does. */
export interface NavFold {
  fold: string;
  name: string;
  icon: Icon;
  links: NavLink[];
}

const DESK: Need = ['pms.reservation.view', 'pms.property.view'];

/**
 * The sidebar, top to bottom: the day's work first, money and reports last. Setting the hotel up
 * (room types, rooms, rates, pricing rules, services, outlets and menus) is in Settings. Each page shows only to a
 * member whose role does its work, so a cook sees the kitchen and a housekeeper the rooms to clean.
 */
export const NAV_ENTRIES: (NavLink | NavFold)[] = [
  { name: 'Overview', path: 'overview', icon: IconLayoutDashboard, action: DESK },
  { name: 'Front desk', path: 'front-desk', icon: IconDoor, action: DESK, count: 'frontDesk' },
  {
    name: 'Cash shifts',
    path: 'shifts',
    icon: IconCash,
    action: SHIFTS_ACCESS,
    setting: 'cashShifts',
  },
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
  { name: 'My rooms', path: 'my-rooms', icon: IconChecklist, action: MY_ROOMS_ACCESS },
  {
    name: 'Maintenance',
    path: 'maintenance',
    icon: IconTool,
    action: 'pms.maintenance.view',
    count: 'maintenance',
  },
  {
    name: 'Service orders',
    path: 'service-orders',
    icon: IconBellRinging,
    action: 'pms.service.view',
    count: 'serviceOrders',
  },
  {
    fold: 'restaurant',
    name: 'Restaurant',
    icon: IconToolsKitchen2,
    links: [
      {
        name: 'Restaurant overview',
        path: 'restaurant',
        icon: IconChartPie,
        action: ['pms.check.view', 'pms.report.view'],
      },
      { name: 'Point of sale', path: 'pos', icon: IconCashRegister, action: 'pms.check.work' },
      { name: 'Kitchen', path: 'kitchen', icon: IconFlame, action: 'pms.kitchen.work' },
      {
        name: 'Table bookings',
        path: 'table-bookings',
        icon: IconCalendarTime,
        action: 'pms.table_booking.view',
      },
      { name: 'Checks', path: 'checks', icon: IconReceipt2, action: 'pms.check.view' },
    ],
  },
  { name: 'Folios', path: 'folios', icon: IconReceipt, action: 'pms.folio.view' },
  {
    name: 'Channels',
    path: 'channels',
    icon: IconPlugConnected,
    action: 'pms.channel.view',
    count: 'channels',
  },
  { name: 'Reports', path: 'reports', icon: IconChartBar, action: 'pms.report.view' },
];

/** A labelled group under the list, as eCommerce and TMS have. */
export interface NavGroup {
  name: string;
  links: NavLink[];
}

const MTO: Need = 'pms.mto.registration';

/** MTO's pages, in a frame: the registration, then what only an active member opens. */
export const NAV_GROUPS: NavGroup[] = [
  {
    name: 'MTO',
    links: [
      { name: 'Membership registration', path: 'mto', icon: IconFileCertificate, action: MTO },
      {
        name: 'Tour guides and interpreters',
        path: 'mto/guides',
        icon: IconMap2,
        action: MTO,
        mtoMember: true,
      },
      {
        name: 'Teachers and researchers',
        path: 'mto/teachers',
        icon: IconSchool,
        action: MTO,
        mtoMember: true,
      },
      {
        name: 'Tourist transport drivers',
        path: 'mto/drivers',
        icon: IconBus,
        action: MTO,
        mtoMember: true,
      },
      { name: 'Chefs', path: 'mto/chefs', icon: IconChefHat, action: MTO, mtoMember: true },
      { name: 'Job offers', path: 'mto/jobs', icon: IconBriefcase, action: MTO, mtoMember: true },
      { name: 'News', path: 'mto/news', icon: IconNews, action: MTO, mtoMember: true },
    ],
  },
];

/** Every page the sidebar opens, folded and grouped ones included, in the sidebar's order. */
export const NAV: NavLink[] = [
  ...NAV_ENTRIES.flatMap((entry) => ('fold' in entry ? entry.links : [entry])),
  ...NAV_GROUPS.flatMap((group) => group.links),
];
