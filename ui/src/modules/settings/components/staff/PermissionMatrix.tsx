import { orpc as core } from '@erxes/core-contract/client';
import { IconCheck, IconExternalLink, IconShieldLock } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { ScrollArea, Skeleton } from 'erxes-ui';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Blank } from '~/components/Blank.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { Section } from '@/settings/components/form/Section.tsx';
import { grants, permissionAreas, permissionRoles } from '@/settings/utils/permissions.ts';

/** Core's page where roles and their permissions are edited. */
const ROLES_PATH = '/settings/roles';

type Area = ReturnType<typeof permissionAreas>[number];

type Column = ReturnType<typeof permissionRoles>[number];

/** A role's heading: its name, how many permissions it carries and who has it. */
const RoleHead = ({ role, total }: { role: Column; total: number }) => {
  const { t } = useTranslation('pms');

  return (
    <th
      scope="col"
      className="sticky top-0 z-10 min-w-28 border-b border-l bg-sidebar px-3 py-2 text-center align-bottom"
    >
      <span translate="no" className="block truncate text-xs font-semibold">
        {t(role.name)}
      </span>
      <span className="block text-xs font-normal text-muted-foreground tabular-nums">
        {role.count === total
          ? t('permissions-all', 'Every permission')
          : t('permissions-granted', 'Permissions: {{count}}/{{total}}', {
              count: role.count,
              total,
            })}
      </span>
      <span className="block text-xs font-normal text-muted-foreground">
        {t('permissions-members', 'Members: {{count}}', { count: role.members })}
      </span>
    </th>
  );
};

/** One permission with a mark under each role that carries it. */
const PermissionRow = ({
  permission,
  columns,
}: {
  permission: Area['permissions'][number];
  columns: Column[];
}) => {
  const { t } = useTranslation('pms');

  return (
    <tr className="hover:bg-accent/40">
      <th
        scope="row"
        className="sticky left-0 z-10 border-b bg-background px-3 py-2 text-left font-normal"
      >
        {t(permission.label)}
      </th>
      {columns.map((role) => (
        <td key={role.key} className="border-b border-l px-3 py-2 text-center">
          {grants(role, permission.action) ? (
            <IconCheck className="mx-auto size-4 text-success" aria-label={t('Allowed')} />
          ) : (
            <span className="text-muted-foreground" aria-label={t('Not allowed')}>
              –
            </span>
          )}
        </td>
      ))}
    </tr>
  );
};

/** Areas down the side, roles across the top; both headings stay put while it scrolls. */
const PermissionTable = ({
  areas,
  columns,
  total,
}: {
  areas: Area[];
  columns: Column[];
  total: number;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex max-h-160 flex-col rounded-lg border">
      <ScrollArea.Root className="min-h-0">
        <ScrollArea.Viewport render={<section />} aria-label={t('Permissions')} tabIndex={0}>
          <table className="w-full border-separate border-spacing-0 text-sm">
            <caption className="sr-only">{t('Permissions')}</caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="sticky top-0 left-0 z-20 min-w-64 border-b bg-sidebar px-3 py-2 text-left text-xs font-medium text-muted-foreground"
                >
                  {t('Permission')}
                </th>
                {columns.map((role) => (
                  <RoleHead key={role.key} role={role} total={total} />
                ))}
              </tr>
            </thead>
            <tbody>
              {areas.map((area) => (
                <Fragment key={area.name}>
                  <tr>
                    <th
                      scope="colgroup"
                      colSpan={columns.length + 1}
                      className="sticky left-0 border-b bg-muted/60 px-3 py-1.5 text-left text-xs font-semibold text-muted-foreground"
                    >
                      {t(area.name)}
                    </th>
                  </tr>
                  {area.permissions.map((permission) => (
                    <PermissionRow
                      key={permission.action}
                      permission={permission}
                      columns={columns}
                    />
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </ScrollArea.Viewport>
        <ScrollArea.Bar orientation="horizontal" />
        <ScrollArea.Bar />
      </ScrollArea.Root>
    </div>
  );
};

/** Settings › Permissions: which role may do what in property management, as core's roles say. */
export const PermissionMatrix = () => {
  const { t } = useTranslation('pms');
  const roles = useQuery(core.roles.list.queryOptions());
  const catalog = useQuery(core.roles.permissions.queryOptions());

  const areas = permissionAreas(catalog.data?.data ?? []);
  const actions = areas.flatMap((area) => area.permissions.map(({ action }) => action));
  const columns = permissionRoles(roles.data?.data ?? [], actions);
  const error = roles.error ?? catalog.error;
  const loading = roles.isPending || catalog.isPending;

  return (
    <Section
      id="permissions"
      title={t('Permissions')}
      description={t(
        'permissions-description',
        'What each role may do in property management. Roles are shared with the rest of erxes, so they are edited in Settings › Roles.',
      )}
      action={
        <Link
          to={ROLES_PATH}
          className="inline-flex items-center gap-1 text-xs text-primary-text underline-offset-4 hover:underline"
        >
          {t('permissions-edit-roles', 'Edit in Settings › Roles')}
          <IconExternalLink className="size-3.5" aria-hidden />
        </Link>
      }
    >
      <ErrorText error={error} />
      {loading && !error && <Skeleton className="h-64 w-full" />}
      {!loading && !error && columns.length === 0 && (
        <Blank
          icon={IconShieldLock}
          title={t('permissions-empty', 'No role works in property management yet')}
          hint={t(
            'permissions-empty-hint',
            'Give a role property management permissions in Settings › Roles.',
          )}
        />
      )}
      {!loading && !error && columns.length > 0 && (
        <PermissionTable areas={areas} columns={columns} total={actions.length} />
      )}
    </Section>
  );
};
