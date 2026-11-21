import { IconInfoCircle } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import type { Catalogue } from '@/settings/types/permissions.ts';
import { RolePermissions } from './RolePermissions.tsx';
import { isOurs } from '@/settings/utils/permissionAction.ts';

/** For a member who may not read roles: what they themselves can do. */
export const OwnPermissions = ({ permissions }: { permissions: Catalogue }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  return (
    <>
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <IconInfoCircle className="mt-0.5 size-4 shrink-0" />
        <span>
          {t(
            'permissions-own-only',
            'Your role doesn’t let you see the organisation’s roles, so this shows only what you can do yourself. Ask an administrator to change it.',
          )}
        </span>
      </p>
      <RolePermissions
        permissions={permissions}
        role={{ name: t('You'), has: (action) => isOurs(action) && can(action) }}
      />
    </>
  );
};
