import { Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { usePermissionRole } from '@/settings/hooks/permissions/usePermissionRole.ts';
import type { PermissionRolesProps } from '@/settings/types/permissions.ts';
import { RolePermissions } from './RolePermissions.tsx';

export const PermissionRoles = ({ permissions, roles }: PermissionRolesProps) => {
  const { t } = useTranslation('pms');
  const { role, model, setSelected } = usePermissionRole(roles);

  if (!role || !model) return <p className="text-sm text-muted-foreground">{t('No roles')}</p>;

  return (
    <div className="flex flex-col gap-5">
      <Select
        value={role.key}
        onValueChange={(value) => setSelected(value ?? '')}
        disabled={model.saving}
      >
        <Select.Trigger aria-label={t('Role')} className="w-full max-w-72">
          <Select.Value>{t(role.name)}</Select.Value>
        </Select.Trigger>
        <Select.Content>
          {roles.map(({ key, name }) => (
            <Select.Item key={key} value={key}>
              {t(name)}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
      <RolePermissions permissions={permissions} role={model.access} saving={model.saving} />
    </div>
  );
};
