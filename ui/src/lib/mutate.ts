import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useErrorText } from '~/lib/errors.ts';
import { orpc } from '~/orpc.ts';

/** For a form that prints the mutation's `error` itself: refetches, and says nothing more. */
export const useAfterSave = <T = unknown>(onDone?: (saved: T) => void) => {
  const queryClient = useQueryClient();

  return {
    onSuccess: (saved: T) => {
      void queryClient.invalidateQueries({ queryKey: orpc.key() });
      onDone?.(saved);
    },
  };
};

/** For a button with no form around it: refetches, and shows a refusal as a toast. */
export const useAfterChange = <T = unknown>(onDone?: (saved: T) => void) => {
  const errorText = useErrorText();

  return {
    ...useAfterSave(onDone),
    onError: (error: Error) => {
      toast({ variant: 'destructive', title: errorText(error) });
    },
  };
};
