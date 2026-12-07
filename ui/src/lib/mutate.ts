import { useQueryClient } from '@tanstack/react-query';
import { toastError, useErrorText } from '~/lib/errors.ts';
import { orpc } from '~/orpc.ts';

/** For a form that prints the mutation's `error` itself, which a `PanelForm` also toasts: refetches. */
export const useAfterSave = <T = unknown>(onDone?: (saved: T) => void) => {
  const queryClient = useQueryClient();

  return {
    onSuccess: (saved: T) => {
      void queryClient.invalidateQueries({ queryKey: orpc.key() });
      onDone?.(saved);
    },
  };
};

/**
 * For a button outside a `PanelForm`: refetches, and shows a refusal as a toast. A form toasts
 * the refusal it prints itself.
 */
export const useAfterChange = <T = unknown>(onDone?: (saved: T) => void) => {
  const errorText = useErrorText();

  return {
    ...useAfterSave(onDone),
    onError: (error: Error) => {
      toastError(errorText(error));
    },
  };
};
