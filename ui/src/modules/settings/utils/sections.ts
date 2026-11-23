import {
  IconBell,
  IconCalendarX,
  IconChartBar,
  IconClock,
  IconCreditCard,
  IconHash,
  IconReceiptTax,
  IconShieldCheck,
  IconSparkles,
  IconUserCheck,
  IconWorld,
  type Icon,
} from '@tabler/icons-react';

/** The sidebar's groups of settings pages, in order. The English name is the translation key. */
const SETTINGS_GROUPS = ['Bookings', 'Money', 'Operations', 'Access and connections'] as const;

interface SettingsSection {
  id: string;
  group: (typeof SETTINGS_GROUPS)[number];
  /** The English name, which is the translation key. */
  name: string;
  icon: Icon;
  /**
   * `form`: a page of the one settings form, saved by its Save bar. `instant`: a page whose
   * changes save at once, so it shows no Save bar.
   */
  saves: 'form' | 'instant';
  /** A table needs more room than a column of fields. */
  wide?: boolean;
}

/** The settings pages in the sidebar's order, group by group: `/pms/settings/<id>`. */
export const SETTINGS_SECTIONS = [
  { id: 'numbering', group: 'Bookings', name: 'Numbering', icon: IconHash, saves: 'form' },
  {
    id: 'arrivals',
    group: 'Bookings',
    name: 'Arrivals and departures',
    icon: IconClock,
    saves: 'form',
  },
  { id: 'guests', group: 'Bookings', name: 'Guests', icon: IconUserCheck, saves: 'form' },
  {
    id: 'cancellations',
    group: 'Bookings',
    name: 'Cancellations',
    icon: IconCalendarX,
    saves: 'form',
  },
  { id: 'tax', group: 'Money', name: 'Tax and receipts', icon: IconReceiptTax, saves: 'form' },
  { id: 'payments', group: 'Money', name: 'Payments', icon: IconCreditCard, saves: 'form' },
  {
    id: 'housekeeping',
    group: 'Operations',
    name: 'Housekeeping',
    icon: IconSparkles,
    saves: 'form',
  },
  { id: 'reports', group: 'Operations', name: 'Reports', icon: IconChartBar, saves: 'form' },
  {
    id: 'notifications',
    group: 'Operations',
    name: 'Notifications',
    icon: IconBell,
    saves: 'form',
  },
  {
    id: 'permissions',
    group: 'Access and connections',
    name: 'Permissions',
    icon: IconShieldCheck,
    saves: 'instant',
    wide: true,
  },
  {
    id: 'website',
    group: 'Access and connections',
    name: 'Website API',
    icon: IconWorld,
    saves: 'instant',
  },
] as const satisfies SettingsSection[];

export type SectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

export const sectionOf = (id: string | undefined): SettingsSection | undefined =>
  SETTINGS_SECTIONS.find((section) => section.id === id);

/** Each group with its pages, in the sidebar's order. */
export const settingsByGroup = () =>
  SETTINGS_GROUPS.map((group) => ({
    group,
    sections: SETTINGS_SECTIONS.filter((section) => section.group === group),
  }));
