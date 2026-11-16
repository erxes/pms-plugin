import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { orpc } from '../orpc.ts';

export const useAfterChange = <T = unknown>(onDone?: (saved: T) => void) => {
  const queryClient = useQueryClient();

  return {
    onSuccess: (saved: T) => {
      void queryClient.invalidateQueries({ queryKey: orpc.key() });
      onDone?.(saved);
    },
    onError: (error: Error) => {
      toast({ variant: 'destructive', title: error.message });
    },
  };
};
