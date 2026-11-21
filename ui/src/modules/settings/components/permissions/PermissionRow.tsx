import { Badge, Checkbox, cn } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { PermissionRowProps } from '@/settings/types/permissions.ts';

export const PermissionRow = ({ permission, role, saving }: PermissionRowProps) => {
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
