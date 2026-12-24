import { describe, expect, it } from 'vite-plus/test';
import { sectionsFor } from '@/settings/utils/sections.ts';
import {
  EVERY_PROPERTY,
  NO_ROLE,
  OLD_RIGHTS,
  placePicked,
  placeShown,
  roleChange,
  roleShown,
  staffRows,
  type TeamMember,
} from '@/settings/utils/staff.ts';

const member = (id: string, role: string, fullName: string): TeamMember => ({
  id,
  role,
  fullName,
  username: null,
  email: null,
});

const team = [
  member('owner-1', 'owner', 'Oyun'),
  member('desk-1', 'member', 'Bat'),
  member('roamer', 'member', 'Gerel'),
  member('cashier', 'member', 'Saraa'),
  member('new', 'member', 'Dulmaa'),
  member('waiting', 'member', 'Tuya'),
];

const rows = staffRows(
  team,
  [
    { userId: 'desk-1', propertyId: 'saruul', roleId: 'desk', outletIds: [] },
    { userId: 'roamer', propertyId: null, roleId: 'manager', outletIds: [] },
    { userId: 'cashier', propertyId: 'saruul', roleId: 'gone', outletIds: ['bar', 'old'] },
  ],
  ['waiting'],
  {
    roles: new Map([
      ['desk', 'Ресепшн'],
      ['manager', 'Менежер'],
    ]),
    properties: new Map([['saruul', 'Saruul']]),
    outlets: new Map([['bar', 'Bar']]),
  },
);

const rowOf = (id: string) => rows.find((row) => row.id === id);

const shownFor = (id: string) => {
  const row = rowOf(id);

  return row && { shown: roleShown(row), kept: roleChange(row, roleShown(row)) };
};

const always = () => true;

describe('staff rows', () => {
  it('marks core’s owners and admins, who need no PMS role', () => {
    expect(rowOf('owner-1')).toMatchObject({ name: 'Oyun', manager: true, assignment: null });
  });

  it('names a member’s PMS role, property and outlets', () => {
    expect(rowOf('desk-1')).toMatchObject({
      manager: false,
      role: 'Ресепшн',
      property: 'Saruul',
      outlets: [],
    });
  });

  it('leaves the property out for a member who works in every one', () => {
    expect(rowOf('roamer')).toMatchObject({
      role: 'Менежер',
      property: null,
      assignment: { propertyId: null },
    });
  });

  it('shows an outlet it can’t name by its id, and a role it can’t name as none', () => {
    expect(rowOf('cashier')).toMatchObject({ role: null, outlets: ['Bar', 'old'] });
  });

  it('a member PMS gave no place has no assignment', () => {
    expect(rowOf('new')).toMatchObject({ assignment: null, role: null, property: null });
  });

  it('tells a member still on old core rights from one with no role', () => {
    expect(rowOf('waiting')).toMatchObject({ waiting: true, assignment: null, role: null });
    expect(shownFor('waiting')).toEqual({ shown: OLD_RIGHTS, kept: undefined });
    expect(shownFor('new')).toEqual({ shown: NO_ROLE, kept: undefined });
    expect(shownFor('desk-1')).toEqual({ shown: 'desk', kept: undefined });
  });

  it('saves a role only when it was changed, and no role when that was picked', () => {
    const waiting = rowOf('waiting');
    const desk = rowOf('desk-1');

    expect(waiting && roleChange(waiting, NO_ROLE)).toBeNull();
    expect(waiting && roleChange(waiting, 'desk')).toBe('desk');
    expect(desk && roleChange(desk, NO_ROLE)).toBeNull();
  });

  it('preselects no property for a member without a place, waiting or not', () => {
    const shown = ['waiting', 'new', 'roamer', 'desk-1'].map((id) => {
      const row = rowOf(id);

      return row && placeShown(row);
    });

    expect(shown).toEqual(['', '', EVERY_PROPERTY, 'saruul']);
  });

  it('saves every property only when it was picked', () => {
    expect(placePicked('')).toBeUndefined();
    expect(placePicked(EVERY_PROPERTY)).toBeNull();
    expect(placePicked('saruul')).toBe('saruul');
  });

  it('staff and roles are hidden from a member who works in one property', () => {
    expect(sectionsFor(always, false).map((section) => section.id)).not.toContain('staff');
    expect(sectionsFor(always, true).map((section) => section.id)).toEqual(
      expect.arrayContaining(['staff', 'roles']),
    );
  });
});
