import { IconExternalLink } from '@tabler/icons-react';
import { buttonVariants, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ErrorText } from '~/components/Page.tsx';
import { Section } from '@/settings/components/form/Section.tsx';
import { usePermissionCatalogue } from '@/settings/hooks/permissions/usePermissionCatalogue.ts';
import { OwnPermissions } from './OwnPermissions.tsx';
import { PermissionRoles } from './PermissionRoles.tsx';

/** Core's own page for roles: create one, rename it, add a ready-made set, see who has it. */
const ROLES_PATH = '/settings/roles';

/** Settings › Permissions: the plugin's permissions against the organisation's roles, which are core's. */
export const PermissionsSettings = () => {
  const { t } = useTranslation('pms');

  const { permissions, roles, refused, error } = usePermissionCatalogue();

  return (
    <Section
      id="permissions"
      title={t('Permissions')}
      description={t(
        'permissions-hint',
        'Choose a role to see what its members can do. Changes save immediately.',
      )}
      action={
        <Link to={ROLES_PATH} className={buttonVariants({ variant: 'outline' })}>
          <IconExternalLink />
          {t('Manage roles')}
        </Link>
      }
    >
      {error ? (
        <ErrorText error={error} />
      ) : permissions && roles ? (
        <PermissionRoles permissions={permissions} roles={roles} />
      ) : permissions && refused ? (
        <OwnPermissions permissions={permissions} />
      ) : (
        <Skeleton className="h-96 w-full" />
      )}
    </Section>
  );
};
