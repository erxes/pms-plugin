import { isApiError, messageOf, orpc as core } from '@erxes/core-contract/client';
import { IconExternalLink, IconInfoCircle } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { buttonVariants, Select, Skeleton, toast, useConfirm } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { orpc, PLUGIN } from '~/orpc.ts';
import { type RoleAccess, RolePermissions } from './RolePermissions.tsx';
import { Section } from '@/settings/form/Section.tsx';

/** Core's own page for roles: create one, rename it, add a ready-made set, see who has it. */
const ROLES_PATH = '/settings/roles';

/** The core permission that changes a role; reading roles needs none. */
const MANAGE_ROLES = 'roles.manage';

const isOurs = (action: string): action is `${typeof PLUGIN}.${string}` =>
  action.startsWith(`${PLUGIN}.`);

type Role = Awaited<ReturnType<typeof core.roles.list.call>>['data'][number];

interface PermissionChange {
  key: string;
  action: string;
  on: boolean;
  remove?: string[];
}

const Note = ({ children }: { children: ReactNode }) => (
  <p className="flex items-start gap-2 text-sm text-muted-foreground">
    <IconInfoCircle className="mt-0.5 size-4 shrink-0" />
    <span>{children}</span>
  </p>
);

const usePermissionUpdate = () => {
  const { t } = useTranslation('pms');
  const queryClient = useQueryClient();
  const { confirm } = useConfirm();
  const labels = useConfirmLabels();

  const update = useMutation({
    mutationFn: async ({ key, action, on, remove }: PermissionChange) => {
      const { data } = await core.roles.list.call();
      const role = data.find((item) => item.key === key);

      if (!role) throw new Error(t('role-unavailable', 'This role is no longer available.'));

      const permissions = new Set(role.permissions);

      if (remove?.length) {
        const catalogue = await core.roles.permissions.call();
        const available = new Set(catalogue.data.map((item) => item.action));

        for (const grant of remove) {
          if (!available.has(grant)) permissions.delete(grant);
        }
      }

      if (on) permissions.add(action);
      else permissions.delete(action);

      return core.roles.update.call({ key, permissions: [...permissions] });
    },
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: core.roles.key() }),
        queryClient.invalidateQueries({ queryKey: core.auth.me.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.key() }),
      ]),
  });

  const showError = (error: unknown) =>
    toast({
      variant: 'destructive',
      title: t('role-save-failed', 'Couldn’t change the role'),
      description: messageOf(error),
    });

  const apply = async (change: PermissionChange) => {
    try {
      await update.mutateAsync(change);
    } catch (error) {
      if (
        !isApiError(error, 'UNKNOWN_PERMISSION') ||
        error.data.permissions.includes(change.action)
      ) {
        showError(error);

        return;
      }

      const remove = [...new Set(error.data.permissions)];

      await confirm({
        message: t('remove-stale-grants', 'Remove unregistered permissions?'),
        options: {
          ...labels,
          okLabel: t('remove-stale-grants-save', 'Remove and save'),
          description: t(
            'remove-stale-grants-hint',
            'The role still has these permissions, which core no longer recognises. Remove them to save your change.',
          ),
          content: (
            <ul className="max-h-48 list-disc overflow-auto pl-5 text-sm wrap-anywhere">
              {remove.map((grant) => (
                <li key={grant}>{grant}</li>
              ))}
            </ul>
          ),
        },
      });
      await update.mutateAsync({ ...change, remove }).catch(showError);
    }
  };

  return { apply, pending: update.isPending ? update.variables : undefined };
};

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

type Catalogue = Awaited<ReturnType<typeof core.roles.permissions.call>>['data'];

const Roles = ({ permissions, roles }: { permissions: Catalogue; roles: Role[] }) => {
  const { t } = useTranslation('pms');
  const [selected, setSelected] = useState('');
  const me = useQuery(core.auth.me.queryOptions({ staleTime: 60_000 }));
  const mine = me.data?.permissions ?? [];

  const role =
    roles.find(({ key }) => key === selected) ?? roles.find(({ editable }) => editable) ?? roles[0];

  const model = useRoleAccess(role, mine.includes(MANAGE_ROLES) || mine.includes('*'));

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

/** For a member who may not read roles: what they themselves can do. */
const OwnPermissions = ({ permissions }: { permissions: Catalogue }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  return (
    <>
      <Note>
        {t(
          'permissions-own-only',
          'Your role doesn’t let you see the organisation’s roles, so this shows only what you can do yourself. Ask an administrator to change it.',
        )}
      </Note>
      <RolePermissions
        permissions={permissions}
        role={{ name: t('You'), has: (action) => isOurs(action) && can(action) }}
      />
    </>
  );
};

/** Settings › Permissions: the plugin's permissions against the organisation's roles, which are core's. */
export const PermissionsSettings = () => {
  const { t } = useTranslation('pms');

  const catalogue = useQuery(
    core.roles.permissions.queryOptions({
      staleTime: 60_000,
      select: ({ data }) => data.filter((permission) => permission.source === PLUGIN),
    }),
  );

  const roles = useQuery(core.roles.list.queryOptions({ staleTime: 60_000, retry: false }));
  const refused = isApiError(roles.error, 'NOT_ALLOWED');
  const error = catalogue.error ?? (refused ? null : roles.error);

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
      ) : catalogue.data && roles.data ? (
        <Roles permissions={catalogue.data} roles={roles.data.data} />
      ) : catalogue.data && refused ? (
        <OwnPermissions permissions={catalogue.data} />
      ) : (
        <Skeleton className="h-96 w-full" />
      )}
    </Section>
  );
};
