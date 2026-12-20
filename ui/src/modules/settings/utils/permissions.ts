import type { PermissionInfo, Role } from '@erxes/core-contract';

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

/** Whether a role carries a permission; owners and admins carry `*`, so every one. */
export const grants = (role: Pick<Role, 'permissions'>, action: string) =>
  role.permissions.includes('*') || role.permissions.includes(action);

/** Property management's permissions, grouped by area in the order core lists them. */
export const permissionAreas = (catalog: PermissionInfo[]) => {
  const areas = new Map<string, PermissionInfo[]>();

  for (const permission of catalog) {
    if (!permission.action.startsWith(PREFIX)) continue;

    const area = permission.action.split('.')[1] ?? '';
    const name = AREAS[area] ?? area;

    areas.set(name, [...(areas.get(name) ?? []), permission]);
  }

  return [...areas].map(([name, permissions]) => ({ name, permissions }));
};

/** The roles worth a column: those that carry a property management permission or have members. */
export const permissionRoles = (roles: Role[], actions: readonly string[]) =>
  roles
    .map((role) => ({ ...role, count: actions.filter((action) => grants(role, action)).length }))
    .filter((role) => role.count > 0 || role.members > 0);
