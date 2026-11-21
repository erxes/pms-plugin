import {
  IconBell,
  IconBuilding,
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
import type { Need } from '~/lib/access.tsx';

interface SettingsSection {
  id: string;
  /** The English name, which is the translation key. */
  name: string;
  icon: Icon;
  /**
   * `form`: a page of the one settings form, saved by its Save bar. `instant`: a page whose
   * changes save at once, so it shows no Save bar.
   */
  saves: 'form' | 'instant';
  /** What the member needs besides `pms.settings.manage` to see the page. */
  action?: Need;
  /** A table needs more room than a column of fields. */
  wide?: boolean;
}

/** The settings pages in the sidebar's order: `/pms/settings/<id>`. */
export const SETTINGS_SECTIONS = [
  {
    id: 'property',
    name: 'Properties',
    icon: IconBuilding,
    saves: 'instant',
    action: 'pms.property.view',
    wide: true,
  },
  { id: 'numbering', name: 'Numbering', icon: IconHash, saves: 'form' },
  { id: 'arrivals', name: 'Arrivals and departures', icon: IconClock, saves: 'form' },
  { id: 'guests', name: 'Guests', icon: IconUserCheck, saves: 'form' },
  { id: 'tax', name: 'Tax', icon: IconReceiptTax, saves: 'form' },
  { id: 'payments', name: 'Payments', icon: IconCreditCard, saves: 'form' },
  { id: 'cancellations', name: 'Cancellations', icon: IconCalendarX, saves: 'form' },
  { id: 'housekeeping', name: 'Housekeeping', icon: IconSparkles, saves: 'form' },
  { id: 'reports', name: 'Reports', icon: IconChartBar, saves: 'form' },
  { id: 'notifications', name: 'Notifications', icon: IconBell, saves: 'form' },
  { id: 'permissions', name: 'Permissions', icon: IconShieldCheck, saves: 'instant', wide: true },
  { id: 'website', name: 'Website API', icon: IconWorld, saves: 'instant' },
] as const satisfies SettingsSection[];

export type SectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

/** The page with the property's own details, or the list of them. */
export const PROPERTY_SETTINGS = '/pms/settings/property';

export const sectionOf = (id: string | undefined): SettingsSection | undefined =>
  SETTINGS_SECTIONS.find((section) => section.id === id);

/** The pages the member may open, given what they `can` do. */
export const sectionsFor = (can: (need: Need) => boolean): SettingsSection[] =>
  SETTINGS_SECTIONS.filter((section) => !('action' in section) || can(section.action));
