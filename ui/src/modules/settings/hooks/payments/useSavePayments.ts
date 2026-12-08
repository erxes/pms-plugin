import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import type { Outputs } from '~/lib/api.ts';
import { useErrorText } from '~/lib/errors.ts';
import { orpc } from '~/orpc.ts';

type Choice = Outputs['property']['setPayments'];

/**
 * Saves a change to the property's payments at once. The page shows it in the same click, and
 * saves of one property go in order, so quick clicks are neither lost nor reordered.
 */
export const useSavePayments = (propertyId: string) => {
  const queryClient = useQueryClient();
  const errorText = useErrorText();
  const shown = orpc.property.payments.queryKey({ input: { propertyId } });
  const saving = orpc.property.setPayments.mutationKey();

  const save = useMutation(
    orpc.property.setPayments.mutationOptions({
      scope: { id: `pms-payments:${propertyId}` },
      onError: (error) => toast({ variant: 'destructive', title: errorText(error) }),
      // The last save of a burst reads back what the API kept, and what the desk now offers.
      onSettled: () => {
        if (queryClient.isMutating({ mutationKey: saving }) > 1) return;

        void queryClient.invalidateQueries({ queryKey: orpc.property.payments.key() });
        void queryClient.invalidateQueries({ queryKey: orpc.payment.gateways.key() });
      },
    }),
  );

  /**
   * `change` gets what the page shows now, which earlier clicks already changed, so a click that
   * lands before the page draws the last one still builds on it.
   */
  return (change: (now: Choice) => Partial<Choice>) => {
    const now = queryClient.getQueryData(shown);

    if (!now) return;

    const next = { gatewayIds: now.gatewayIds, ebarimtId: now.ebarimtId, ...change(now) };

    // A read still on its way would draw the old choice over this one.
    void queryClient.cancelQueries({ queryKey: shown });
    queryClient.setQueryData(shown, { ...now, ...next });
    save.mutate({ propertyId, ...next });
  };
};
