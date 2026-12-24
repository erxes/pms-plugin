import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { CheckRecord } from '@/restaurant/types.ts';

/**
 * Opens a check at the till. The new check is empty, so it is shown at once instead of a
 * skeleton, and the first tap on the menu has a check to appear on.
 */
export const useOpenCheck = (onOpened?: (id: string) => void) => {
  const queryClient = useQueryClient();
  const after = useAfterChange<{ id: string }>(({ id }) => onOpened?.(id));

  return useMutation(
    orpc.check.open.mutationOptions({
      ...after,
      onSuccess: (opened) => {
        const empty: CheckRecord = {
          ...opened,
          lines: [],
          tax: 0,
          due: 0,
          paid: null,
          balance: null,
        };

        const input = { id: opened.id };

        queryClient.setQueryData(orpc.check.review.queryKey({ input }), empty);
        queryClient.setQueryData(orpc.check.get.queryKey({ input }), empty);
        after.onSuccess(opened);
      },
    }),
  );
};
