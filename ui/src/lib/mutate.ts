import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { orpc } from '../orpc.ts';

export const useAfterChange = (onDone?: () => void) => {
  const queryClient = useQueryClient();

  return {
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: orpc.key() });
      onDone?.();
    },
    onError: (error: Error) => {
      toast({ variant: 'destructive', title: error.message });
    },
  };
};
