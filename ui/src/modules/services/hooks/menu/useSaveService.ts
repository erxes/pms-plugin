import { orpc as core } from '@erxes/core-contract/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { SaveService, MenuLine } from '@/services/types/menu.ts';

/** Saves the fields a row changed, at once; null for a member who may not change the menu. */
export const useSaveService = (service: Pick<MenuLine, 'id' | 'productId'>): SaveService => {
  const { can } = useAccess();
  const queryClient = useQueryClient();

  // The code, category and pictures are read from erxes, so they are read again.
  const update = useMutation(
    orpc.service.update.mutationOptions({
      ...useAfterChange(
        () => void queryClient.invalidateQueries({ queryKey: core.products.key() }),
      ),
      // Each image save replaces the list, so send saves for the same product in order.
      scope: { id: `pms-service-product-${service.productId}` },
    }),
  );

  return can('pms.service.manage')
    ? (fields, onFailed) => update.mutate({ id: service.id, ...fields }, { onError: onFailed })
    : null;
};
