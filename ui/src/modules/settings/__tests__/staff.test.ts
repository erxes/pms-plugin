import { describe, expect, it } from 'vite-plus/test';
import { sectionsFor } from '@/settings/utils/sections.ts';
import { staffRows, type TeamMember } from '@/settings/utils/staff.ts';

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
];

const rows = staffRows(
  team,
  [
    { userId: 'desk-1', propertyId: 'saruul', roleId: 'desk', outletIds: [] },
    { userId: 'roamer', propertyId: null, roleId: 'manager', outletIds: [] },
    { userId: 'cashier', propertyId: 'saruul', roleId: 'gone', outletIds: ['bar', 'old'] },
  ],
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

  it('staff and roles are hidden from a member who works in one property', () => {
    expect(sectionsFor(always, false).map((section) => section.id)).not.toContain('staff');
    expect(sectionsFor(always, true).map((section) => section.id)).toEqual(
      expect.arrayContaining(['staff', 'roles']),
    );
  });
});
