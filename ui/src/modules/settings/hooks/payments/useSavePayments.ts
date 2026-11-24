import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useErrorText } from '~/lib/errors.ts';
import { orpc } from '~/orpc.ts';

type Choice = { gatewayIds: string[]; ebarimtId: string | null };

/**
 * Saves a change to the property's payments at once. The page shows it before the API answers,
 * and saves of one property go in order, so quick clicks are neither lost nor reordered.
 */
export const useSavePayments = (propertyId: string) => {
  const queryClient = useQueryClient();
  const errorText = useErrorText();
  const shown = orpc.property.payments.queryKey({ input: { propertyId } });
  const saving = orpc.property.setPayments.mutationKey();

  const save = useMutation(
    orpc.property.setPayments.mutationOptions({
      scope: { id: `pms-payments:${propertyId}` },
      onMutate: async (next) => {
        await queryClient.cancelQueries({ queryKey: shown });
        queryClient.setQueryData(
          shown,
          (old) => old && { ...old, gatewayIds: next.gatewayIds, ebarimtId: next.ebarimtId },
        );
      },
      onError: (error) => toast({ variant: 'destructive', title: errorText(error) }),
      // The last save of a burst reads back what the API kept, and what the desk now offers.
      onSettled: () => {
        if (queryClient.isMutating({ mutationKey: saving }) > 1) return;

        void queryClient.invalidateQueries({ queryKey: orpc.property.payments.key() });
        void queryClient.invalidateQueries({ queryKey: orpc.payment.gateways.key() });
      },
    }),
  );

  // Each change starts from what the page shows now, which earlier clicks already changed.
  return (change: Partial<Choice>) => {
    const now = queryClient.getQueryData(shown);

    if (!now) return;

    save.mutate({
      propertyId,
      gatewayIds: change.gatewayIds ?? now.gatewayIds,
      ebarimtId: change.ebarimtId === undefined ? now.ebarimtId : change.ebarimtId,
    });
  };
};
