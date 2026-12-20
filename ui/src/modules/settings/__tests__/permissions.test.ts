import type { PermissionInfo, Role } from '@erxes/core-contract';
import { describe, expect, it } from 'vite-plus/test';
import { grants, permissionAreas, permissionRoles } from '@/settings/utils/permissions.ts';

const permission = (action: string): PermissionInfo => ({
  action,
  group: 'Property management',
  label: action,
  description: null,
  source: 'pms',
  ownerOnly: false,
});

const role = (key: string, permissions: string[], members = 0): Role => ({
  key,
  name: key,
  description: null,
  permissions,
  builtin: false,
  editable: true,
  members,
});

const catalog = [
  permission('contacts.view'),
  permission('pms.reservation.view'),
  permission('pms.folio.view'),
  permission('pms.reservation.manage'),
  permission('pms.outlet.manage'),
  permission('pms.kitchen.work'),
  permission('pms.approval.decide'),
  permission('pms.shift.manage'),
  permission('pms.day.close'),
  permission('pms.audit.view'),
];

describe('permission matrix', () => {
  it('groups property management permissions by area and leaves the rest of erxes out', () => {
    expect(
      permissionAreas(catalog).map(({ name, permissions }) => [
        name,
        permissions.map(({ action }) => action),
      ]),
    ).toEqual([
      ['Reservations', ['pms.reservation.view', 'pms.reservation.manage']],
      ['Folios', ['pms.folio.view']],
      ['Restaurant', ['pms.outlet.manage', 'pms.kitchen.work']],
      ['Approvals', ['pms.approval.decide']],
      ['Cash shifts', ['pms.shift.manage']],
      ['Night audit', ['pms.day.close']],
      ['Audit log', ['pms.audit.view']],
    ]);
  });

  it('an owner or admin carries every permission', () => {
    expect(grants(role('owner', ['*']), 'pms.folio.view')).toBe(true);
    expect(grants(role('desk', ['pms.reservation.view']), 'pms.folio.view')).toBe(false);
  });

  it('shows the roles that work in property management or have members, with their count', () => {
    const actions = ['pms.reservation.view', 'pms.folio.view'];

    const roles = [
      role('owner', ['*'], 1),
      role('desk', ['pms.reservation.view', 'contacts.view'], 3),
      role('sales', ['contacts.view'], 2),
      role('unused', ['contacts.view']),
    ];

    expect(permissionRoles(roles, actions).map(({ key, count }) => [key, count])).toEqual([
      ['owner', 2],
      ['desk', 1],
      ['sales', 0],
    ]);
  });
});
