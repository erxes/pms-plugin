import type { PermissionInfo } from '@erxes/core-contract';
import { describe, expect, it } from 'vite-plus/test';
import { permissionAreas } from '@/settings/utils/permissions.ts';

const permission = (action: string): PermissionInfo => ({
  action,
  group: 'Property management',
  label: action,
  description: null,
  source: 'pms',
  ownerOnly: false,
});

const catalog = [
  permission('contacts.view'),
  permission('pms.property.all'),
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

describe('role rights', () => {
  it('groups what a PMS role may grant by area, leaving the rest of erxes and where to work out', () => {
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
});
