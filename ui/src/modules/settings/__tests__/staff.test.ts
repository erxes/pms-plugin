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
  member('admin-1', 'admin', 'Anu'),
  member('desk-1', 'member', 'Bat'),
  member('desk-2', 'member', 'Dulmaa'),
  member('roamer', 'r_concierge', 'Gerel'),
];

const rows = staffRows(
  team,
  [{ userId: 'desk-1', propertyId: 'saruul' }],
  new Set(['roamer']),
  new Map([
    ['owner', 'Owner'],
    ['r_concierge', 'Консьерж'],
  ]),
);

const can = () => true;

const rowOf = (userId: string) => rows.find((row) => row.userId === userId);

describe('staff assignments', () => {
  it('owners and admins show as every property', () => {
    expect(rowOf('owner-1')).toMatchObject({ access: 'all', propertyId: null, name: 'Oyun' });
    expect(rowOf('admin-1')?.access).toBe('all');
  });

  it('a custom role that works in every property shows as every property', () => {
    expect(rowOf('roamer')?.access).toBe('all');
  });

  it("shows a role by its name, not its key, and a role core doesn't list by its key", () => {
    expect(rowOf('roamer')?.role).toBe('Консьерж');
    expect(rowOf('owner-1')?.role).toBe('Owner');
    expect(rowOf('desk-1')?.role).toBe('member');
  });

  it('an assigned member shows their property', () => {
    expect(rowOf('desk-1')).toMatchObject({ access: 'one', propertyId: 'saruul' });
  });

  it('an unassigned member shows none', () => {
    expect(rowOf('desk-2')).toMatchObject({ access: 'none', propertyId: null });
  });

  it('the permissions section is hidden from an assigned member', () => {
    expect(sectionsFor(can, false).map((section) => section.id)).not.toContain('permissions');
    expect(sectionsFor(can, true).map((section) => section.id)).toContain('permissions');
  });
});
