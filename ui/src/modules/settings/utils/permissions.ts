import type { PermissionInfo } from '@erxes/core-contract';

/** Each permission area (`pms.<area>.*`) under the heading it shows with. */
const AREAS: Record<string, string> = {
  property: 'Property',
  room: 'Rooms',
  rate: 'Rates',
  reservation: 'Reservations',
  stay: 'Front desk',
  guest: 'Guests',
  housekeeping: 'Housekeeping',
  maintenance: 'Maintenance',
  service: 'Services',
  outlet: 'Restaurant',
  hall: 'Restaurant',
  check: 'Restaurant',
  kitchen: 'Restaurant',
  table_booking: 'Restaurant',
  folio: 'Folios',
  approval: 'Approvals',
  payment: 'Payments',
  shift: 'Cash shifts',
  day: 'Night audit',
  report: 'Reports',
  audit: 'Audit log',
  settings: 'Settings',
  channel: 'Channels',
  mto: 'MTO',
};

const PREFIX = 'pms.';

/** Where a member works is their staff row's, so no role grants it. */
const NOT_GRANTED = new Set(['pms.property.all']);

/**
 * The permissions a PMS role may grant, grouped by area in the order core lists them; the rest
 * of erxes is left out.
 */
export const permissionAreas = (catalog: PermissionInfo[]) => {
  const areas = new Map<string, PermissionInfo[]>();

  for (const permission of catalog) {
    if (!permission.action.startsWith(PREFIX) || NOT_GRANTED.has(permission.action)) continue;

    const area = permission.action.split('.')[1] ?? '';
    const name = AREAS[area] ?? area;

    areas.set(name, [...(areas.get(name) ?? []), permission]);
  }

  return [...areas].map(([name, permissions]) => ({ name, permissions }));
};
