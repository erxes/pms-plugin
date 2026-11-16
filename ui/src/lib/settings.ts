import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

export const useSettings = () => useQuery(orpc.settings.get.queryOptions());

const RECORDED_METHODS = ['cash', 'card', 'bank_transfer', 'other'] as const;

export const usePaymentMethods = () => {
  const on = useSettings().data?.paymentMethods ?? [];

  return {
    recorded: RECORDED_METHODS.filter((method) => on.includes(method)),
    online: on.includes('invoice'),
  };
};
