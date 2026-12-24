import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toastError, useErrorText } from '~/lib/errors.ts';
import type { Inputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import type { CheckRecord } from '@/restaurant/types.ts';
import {
  pendingId,
  withAddedLine,
  withLinePatch,
  withoutChange,
  withoutLine,
  type TappedItem,
} from '@/restaurant/utils/checkLines.ts';

type Change = (check: CheckRecord) => CheckRecord;

type Restore = () => void;

/** What the till can switch a check to; a room's check stays room service. */
export type TillOrderType = NonNullable<Inputs['check']['update']['orderType']>;

/**
 * Shows a change on the check the moment it is made. A refusal takes that change back and says why;
 * the check read again once the last change lands stays the truth for prices, kitchen and stock.
 */
const useOptimisticCheck = () => {
  const queryClient = useQueryClient();
  const errorText = useErrorText();

  const apply = async (checkId: string, change: Change, tapped = false): Promise<Restore> => {
    const review = orpc.check.review.queryKey({ input: { id: checkId } });
    const get = orpc.check.get.queryKey({ input: { id: checkId } });

    await Promise.all([
      queryClient.cancelQueries({ queryKey: review }),
      queryClient.cancelQueries({ queryKey: get }),
    ]);

    const undos = [review, get].map((queryKey) => {
      const before = queryClient.getQueryData(queryKey);

      if (!before) return () => undefined;

      const after = change(before);
      queryClient.setQueryData(queryKey, after);

      return () =>
        queryClient.setQueryData(
          queryKey,
          (now) => now && withoutChange(now, { before, after, tapped }),
        );
    });

    return () => {
      for (const undo of undos) undo();
    };
  };

  return {
    apply,
    onError: (error: Error, _variables: unknown, restore: Restore | undefined) => {
      restore?.();
      toastError(errorText(error));
    },
    /** Reads the check again after the last of a run of quick taps, so the lines do not flicker. */
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: orpc.check.key() }) <= 1) {
        void queryClient.invalidateQueries({ queryKey: orpc.key() });
      }
    },
  };
};

type Tap = { checkId: string; item: TappedItem };

/** Adds a tapped dish at once; taps on one check go to the API one after another. */
export const useAddDish = (checkId: string) => {
  const { apply, onError, onSettled } = useOptimisticCheck();

  return useMutation({
    mutationKey: orpc.check.addLine.mutationKey(),
    scope: { id: `pms-check-${checkId}` },
    mutationFn: ({ checkId: id, item }: Tap) =>
      orpc.check.addLine.call({ checkId: id, itemId: item.id }),
    onMutate: ({ checkId: id, item }: Tap) =>
      apply(id, (check) => withAddedLine(check, item, pendingId(), new Date()), true),
    onError,
    onSettled,
  });
};

/** A line's quantity, note or removal, and the check's covers and order type, shown at once. */
export const useCheckEdits = (checkId: string) => {
  const { apply, onError, onSettled } = useOptimisticCheck();
  const scope = { id: `pms-check-${checkId}` };

  const line = useMutation(
    orpc.check.updateLine.mutationOptions({
      scope,
      onMutate: ({ id, ...patch }: Inputs['check']['updateLine']) =>
        apply(checkId, (check) => withLinePatch(check, id, patch)),
      onError,
      onSettled,
    }),
  );

  const remove = useMutation(
    orpc.check.removeLine.mutationOptions({
      scope,
      onMutate: ({ id }: Inputs['check']['removeLine']) =>
        apply(checkId, (check) => withoutLine(check, id)),
      onError,
      onSettled,
    }),
  );

  const update = useMutation(
    orpc.check.update.mutationOptions({
      scope,
      onMutate: ({ covers, orderType }: Inputs['check']['update']) =>
        apply(checkId, (check) => ({
          ...check,
          covers: covers === undefined ? check.covers : covers,
          orderType: orderType ?? check.orderType,
        })),
      onError,
      onSettled,
    }),
  );

  return {
    setQuantity: (id: string, quantity: number) =>
      quantity > 0 ? line.mutate({ id, quantity }) : remove.mutate({ id }),
    setNote: (id: string, note: string, onRefused: () => void) =>
      line.mutate({ id, note }, { onError: onRefused }),
    remove: (id: string, reason?: string) => remove.mutate({ id, reason }),
    setCovers: (covers: number | null) => update.mutate({ id: checkId, covers }),
    setOrderType: (orderType: TillOrderType) => update.mutate({ id: checkId, orderType }),
  };
};

export type CheckEdits = ReturnType<typeof useCheckEdits>;
