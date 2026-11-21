import { orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Role, RoleAccess } from '@/settings/types/permissions.ts';
import { usePermissionUpdate } from './usePermissionUpdate.tsx';

/** The core permission that changes a role; reading roles needs none. */
const MANAGE_ROLES = 'roles.manage';

const useRoleAccess = (role: Role | undefined, mayEdit: boolean) => {
  const { t } = useTranslation('pms');
  const { apply, pending } = usePermissionUpdate();

  if (!role) return null;

  const requested = pending?.key === role.key ? pending : undefined;
  const everything = role.permissions.includes('*');

  const access: RoleAccess = {
    name: t(role.name),
    has: (action) =>
      everything ||
      (requested?.action === action ? requested.on : role.permissions.includes(action)),
    onToggle:
      mayEdit && role.editable && !everything
        ? (action, on) => void apply({ key: role.key, action, on })
        : undefined,
  };

  return { access, saving: pending !== undefined };
};

export const usePermissionRole = (roles: Role[]) => {
  const [selected, setSelected] = useState('');
  const me = useQuery(core.auth.me.queryOptions({ staleTime: 60_000 }));
  const mine = me.data?.permissions ?? [];

  const role =
    roles.find(({ key }) => key === selected) ?? roles.find(({ editable }) => editable) ?? roles[0];

  const model = useRoleAccess(role, mine.includes(MANAGE_ROLES) || mine.includes('*'));

  return { role, model, setSelected };
};
