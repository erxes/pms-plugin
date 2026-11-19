import {
  IconBell,
  IconCalendarX,
  IconChartBar,
  IconClock,
  IconCreditCard,
  IconHash,
  IconReceiptTax,
  IconSparkles,
  IconUserCheck,
  IconWorld,
} from '@tabler/icons-react';

/** The settings pages in the sidebar's order: `/pms/settings/<id>`. The English name is the key. */
export const SETTINGS_SECTIONS = [
  { id: 'numbering', name: 'Numbering', icon: IconHash },
  { id: 'arrivals', name: 'Arrivals and departures', icon: IconClock },
  { id: 'guests', name: 'Guests', icon: IconUserCheck },
  { id: 'tax', name: 'Tax', icon: IconReceiptTax },
  { id: 'payments', name: 'Payments', icon: IconCreditCard },
  { id: 'cancellations', name: 'Cancellations', icon: IconCalendarX },
  { id: 'housekeeping', name: 'Housekeeping', icon: IconSparkles },
  { id: 'reports', name: 'Reports', icon: IconChartBar },
  { id: 'notifications', name: 'Notifications', icon: IconBell },
  { id: 'website', name: 'Website API', icon: IconWorld },
] as const;

export type SectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

export const SETTINGS_HOME = `/pms/settings/${SETTINGS_SECTIONS[0].id}`;

export const sectionOf = (id: string | undefined) =>
  SETTINGS_SECTIONS.find((section) => section.id === id);
