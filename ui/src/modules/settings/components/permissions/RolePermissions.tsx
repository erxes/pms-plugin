import { IconLock } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { byArea } from '@/settings/utils/permissionAreas.ts';
import type { RolePermissionsProps } from '@/settings/types/permissions.ts';
import { PermissionRow } from './PermissionRow.tsx';

export const RolePermissions = ({ permissions, role, saving = false }: RolePermissionsProps) => {
  const { t } = useTranslation('pms');
  const granted = permissions.filter(({ action }) => role.has(action)).length;

  return (
    <div className="min-w-0">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <h2 className="text-sm font-semibold">{role.name}</h2>
        <span className="text-sm text-muted-foreground tabular-nums">
          {t('role-granted', '{{granted}} of {{total}} allowed', {
            granted,
            total: permissions.length,
          })}
        </span>
      </header>
      {!role.onToggle && (
        <p className="mb-4 flex items-center gap-2 text-sm text-muted-foreground">
          <IconLock className="size-4 shrink-0" aria-hidden />
          {t('role-fixed', 'Can’t be changed here')}
        </p>
      )}
      {byArea(permissions).map((area) => (
        <section key={area.name} className="mb-4">
          <h3 className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">
            {t(area.name)}
          </h3>
          <ul>
            {area.permissions.map((permission) => (
              <PermissionRow
                key={permission.action}
                permission={permission}
                role={role}
                saving={saving}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};
