import { isApiError, messageOf, orpc as core } from '@erxes/core-contract/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { orpc } from '~/orpc.ts';
import type { PermissionChange } from '@/settings/types/permissions.ts';

export const usePermissionUpdate = () => {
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
