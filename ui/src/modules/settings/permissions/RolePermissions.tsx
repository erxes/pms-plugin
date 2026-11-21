import { IconLock } from '@tabler/icons-react';
import { Badge, Checkbox, cn } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { byArea } from './permissionAreas.ts';

interface Permission {
  action: string;
  label: string;
  description: string | null;
  ownerOnly: boolean;
}

export interface RoleAccess {
  name: string;
  onToggle?: (action: string, on: boolean) => void;
  has: (action: string) => boolean;
}

const PermissionRow = ({
  permission,
  role,
  saving,
}: {
  permission: Permission;
  role: RoleAccess;
  saving: boolean;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();
  const said = (text: string) => t(text, { nsSeparator: false, keySeparator: false });
  const label = said(permission.label);
  const description = permission.description ? said(permission.description) : undefined;
  const action = permission.action;
  const locked = !role.onToggle || permission.ownerOnly;

  return (
    <li>
      <label
        htmlFor={id}
        className={cn(
          'flex items-start gap-3 rounded-sm px-2 py-2',
          !locked && 'cursor-pointer hover:bg-muted/60',
        )}
      >
        <Checkbox
          id={id}
          className="mt-0.5 shrink-0"
          aria-label={label}
          aria-describedby={description && description !== label ? `${id}-help` : undefined}
          checked={role.has(action)}
          disabled={locked || saving}
          onCheckedChange={(on) => role.onToggle?.(action, on)}
        />
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
            {label}
            {permission.ownerOnly && <Badge variant="secondary">{t('Owner only')}</Badge>}
          </span>
          {description && description !== label && (
            <span id={`${id}-help`} className="mt-0.5 block text-xs text-muted-foreground">
              {description}
            </span>
          )}
        </span>
      </label>
    </li>
  );
};

export const RolePermissions = ({
  permissions,
  role,
  saving = false,
}: {
  permissions: Permission[];
  role: RoleAccess;
  saving?: boolean;
}) => {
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
