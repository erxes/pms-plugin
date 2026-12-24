import {
  IconBed,
  IconBedFlat,
  IconBell,
  IconChefHat,
  IconFileAlert,
  IconListDetails,
  IconMenuOrder,
  IconCalendarX,
  IconCashRegister,
  IconCategory,
  IconClock,
  IconCreditCard,
  IconHash,
  IconHistory,
  IconLayoutBoard,
  IconReceiptTax,
  IconSparkles,
  IconTag,
  IconPrinter,
  IconAdjustmentsDollar,
  IconCalendarDollar,
  IconUserCheck,
  IconShieldLock,
  IconUsers,
  IconWorld,
  type Icon,
} from '@tabler/icons-react';
import type { Need } from '~/lib/access.tsx';

/** The sidebar's groups of settings pages, in order. The English name is the translation key. */
const SETTINGS_GROUPS = [
  'Property',
  'Bookings',
  'Prices',
  'Money',
  'Services and restaurant',
  'Operations',
  'Connections',
  'Staff',
] as const;

interface SettingsSection {
  id: string;
  group: (typeof SETTINGS_GROUPS)[number];
  /** The English name, which is the translation key. */
  name: string;
  icon: Icon;
  /**
   * `form`: a page of the one settings form, saved by its Save bar. `instant`: a page whose
   * changes save at once, so it shows no Save bar. `page`: what saves its own way, such as the
   * rooms, each in its own panel, or core's receipt editor.
   */
  saves: 'form' | 'instant' | 'page';
  /** Who may open it: the permission its changes need, so a menu's manager reaches the menu. */
  action: Need;
}

/** The settings pages in the sidebar's order, group by group: `/pms/settings/<id>`. */
const SETTINGS: Need = 'pms.settings.manage';

export const SETTINGS_SECTIONS = [
  {
    id: 'room-types',
    group: 'Property',
    name: 'Room types',
    icon: IconBedFlat,
    saves: 'page',
    action: 'pms.property.manage',
  },
  {
    id: 'rooms',
    group: 'Property',
    name: 'Rooms',
    icon: IconBed,
    saves: 'page',
    action: 'pms.room.manage',
  },
  {
    id: 'arrivals',
    group: 'Bookings',
    name: 'Arrivals and departures',
    icon: IconClock,
    saves: 'form',
    action: SETTINGS,
  },
  {
    id: 'cancellations',
    group: 'Bookings',
    name: 'Cancellations',
    icon: IconCalendarX,
    saves: 'form',
    action: SETTINGS,
  },
  {
    id: 'guests',
    group: 'Bookings',
    name: 'Guests',
    icon: IconUserCheck,
    saves: 'form',
    action: SETTINGS,
  },
  {
    id: 'numbering',
    group: 'Bookings',
    name: 'Numbering',
    icon: IconHash,
    saves: 'form',
    action: SETTINGS,
  },
  {
    id: 'tags',
    group: 'Bookings',
    name: 'Tags',
    icon: IconTag,
    saves: 'page',
    action: 'pms.reservation.view',
  },
  {
    id: 'rates',
    group: 'Prices',
    name: 'Rate plans',
    icon: IconCalendarDollar,
    saves: 'page',
    action: 'pms.rate.manage',
  },
  {
    id: 'pricing',
    group: 'Prices',
    name: 'Pricing rules',
    icon: IconAdjustmentsDollar,
    saves: 'page',
    action: ['pms.rate.manage', 'pms.property.view'],
  },
  {
    id: 'tax',
    group: 'Money',
    name: 'Tax',
    icon: IconReceiptTax,
    saves: 'form',
    action: SETTINGS,
  },
  {
    id: 'receipts',
    group: 'Money',
    name: 'Receipt printing',
    icon: IconPrinter,
    saves: 'page',
    action: SETTINGS,
  },
  {
    id: 'payments',
    group: 'Money',
    name: 'Payments',
    icon: IconCreditCard,
    saves: 'form',
    action: SETTINGS,
  },
  {
    id: 'shifts',
    group: 'Money',
    name: 'Day close and shifts',
    icon: IconCashRegister,
    saves: 'form',
    action: SETTINGS,
  },
  {
    id: 'accounting',
    group: 'Money',
    name: 'Accounting',
    icon: IconFileAlert,
    saves: 'page',
    action: 'pms.report.view',
  },
  {
    id: 'services',
    group: 'Services and restaurant',
    name: 'Services',
    icon: IconListDetails,
    saves: 'page',
    action: 'pms.service.manage',
  },
  {
    id: 'outlets',
    group: 'Services and restaurant',
    name: 'Outlets',
    icon: IconChefHat,
    saves: 'page',
    action: 'pms.outlet.manage',
  },
  {
    id: 'floor-plans',
    group: 'Services and restaurant',
    name: 'Floor plans',
    icon: IconLayoutBoard,
    saves: 'page',
    action: 'pms.hall.manage',
  },
  {
    id: 'menu-categories',
    group: 'Services and restaurant',
    name: 'Menu categories',
    icon: IconCategory,
    saves: 'page',
    action: 'pms.outlet.manage',
  },
  {
    id: 'menu',
    group: 'Services and restaurant',
    name: 'Menu',
    icon: IconMenuOrder,
    saves: 'page',
    action: 'pms.outlet.manage',
  },
  {
    id: 'housekeeping',
    group: 'Operations',
    name: 'Housekeeping and reports',
    icon: IconSparkles,
    saves: 'form',
    action: SETTINGS,
  },
  {
    id: 'notifications',
    group: 'Operations',
    name: 'Notifications',
    icon: IconBell,
    saves: 'form',
    action: SETTINGS,
  },
  {
    id: 'website',
    group: 'Connections',
    name: 'Website API',
    icon: IconWorld,
    saves: 'instant',
    action: SETTINGS,
  },
  {
    id: 'staff',
    group: 'Staff',
    name: 'Staff',
    icon: IconUsers,
    saves: 'page',
    action: 'pms.property.manage',
  },
  {
    id: 'roles',
    group: 'Staff',
    name: 'Roles',
    icon: IconShieldLock,
    saves: 'page',
    action: 'pms.property.manage',
  },
  {
    id: 'audit-log',
    group: 'Staff',
    name: 'Audit log',
    icon: IconHistory,
    saves: 'page',
    action: 'pms.audit.view',
  },
] as const satisfies SettingsSection[];

export type SectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

export const sectionOf = (id: string | undefined): SettingsSection | undefined =>
  SETTINGS_SECTIONS.find((section) => section.id === id);

type Can = (need: Need) => boolean;

/** Pages only a member who works in every property may open: who works where, with what role. */
const EVERY_PROPERTY_ONLY: readonly string[] = ['staff', 'roles', 'accounting'];

/** The settings pages a member may open, in the sidebar's order. */
export const sectionsFor = (can: Can, seesAll: boolean): SettingsSection[] =>
  SETTINGS_SECTIONS.filter(
    (section) => can(section.action) && (seesAll || !EVERY_PROPERTY_ONLY.includes(section.id)),
  );

/** Each group with the pages a member may open, in the sidebar's order; empty groups left out. */
export const settingsByGroup = (can: Can, seesAll: boolean) =>
  SETTINGS_GROUPS.map((group) => ({
    group,
    sections: sectionsFor(can, seesAll).filter((section) => section.group === group),
  })).filter(({ sections }) => sections.length > 0);
