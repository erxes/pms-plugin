import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

export const useSettings = () => useQuery(orpc.settings.get.queryOptions());

const RECORDED_METHODS = ['cash', 'card', 'bank_transfer', 'other'] as const;

export const usePaymentMethods = () => {
  const on = useSettings().data?.paymentMethods;

  const isOn = (method: (typeof RECORDED_METHODS)[number] | 'invoice') =>
    on === undefined || on.includes(method);

  return { recorded: RECORDED_METHODS.filter(isOn), online: isOn('invoice') };
};
