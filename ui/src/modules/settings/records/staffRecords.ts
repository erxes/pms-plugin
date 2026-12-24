import { IconShieldLock, IconUser } from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { RECORDS } from '~/lib/records.ts';
import { slot } from '~/lib/slot.ts';

const staff = () => import('@/settings/components/staff/StaffPanel.tsx');
const role = () => import('@/settings/components/roles/RolePanel.tsx');

/** A member's PMS role and place, and a role with its rights, as core's record panel opens them. */
export const STAFF_RECORDS: NonNullable<IUIConfig['recordTypes']> = [
  {
    contentType: RECORDS.staff.type,
    title: 'Staff',
    icon: IconUser,
    detailPath: RECORDS.staff.path,
    Title: slot(staff, (loaded) => loaded.StaffTitle),
    Detail: slot(staff, (loaded) => loaded.StaffDetail),
  },
  {
    contentType: RECORDS.role.type,
    title: 'Role',
    icon: IconShieldLock,
    detailPath: RECORDS.role.path,
    Title: slot(role, (loaded) => loaded.RoleTitle),
    Detail: slot(role, (loaded) => loaded.RoleDetail),
    New: slot(role, (loaded) => loaded.RoleNew),
  },
];
