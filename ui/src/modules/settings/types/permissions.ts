import type { orpc as core } from '@erxes/core-contract/client';

export type Role = Awaited<ReturnType<typeof core.roles.list.call>>['data'][number];

export interface PermissionChange {
  key: string;
  action: string;
  on: boolean;
  remove?: string[];
}

export type Catalogue = Awaited<ReturnType<typeof core.roles.permissions.call>>['data'];

type Permission = Pick<Catalogue[number], 'action' | 'label' | 'description' | 'ownerOnly'>;

export interface RoleAccess {
  name: string;
  onToggle?: (action: string, on: boolean) => void;
  has: (action: string) => boolean;
}

export interface PermissionRolesProps {
  permissions: Catalogue;
  roles: Role[];
}

export interface PermissionRowProps {
  permission: Permission;
  role: Pick<RoleAccess, 'has' | 'onToggle'>;
  saving: boolean;
}

export interface RolePermissionsProps {
  permissions: Permission[];
  role: RoleAccess;
  saving?: boolean;
}
