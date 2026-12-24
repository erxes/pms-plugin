import { skipToken, useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

/** A property's settings; waits while the property is not known yet. */
export const useSettings = (propertyId: string | undefined) =>
  useQuery(orpc.settings.get.queryOptions({ input: propertyId ? { propertyId } : skipToken }));

/** The settings a till goes by, which a cashier may read; waits while the property is not known. */
export const useTillSettings = (propertyId: string | undefined) =>
  useQuery(orpc.settings.till.queryOptions({ input: propertyId ? { propertyId } : skipToken }));

export const RECORDED_METHODS = ['cash', 'card', 'bank_transfer', 'other'] as const;

/** The payment methods a property takes; all of them until its settings arrive. */
export const usePaymentMethods = (propertyId: string | undefined) => {
  const on = useTillSettings(propertyId).data?.paymentMethods;

  const isOn = (method: (typeof RECORDED_METHODS)[number] | 'invoice') =>
    on === undefined || on.includes(method);

  return { recorded: RECORDED_METHODS.filter(isOn), online: isOn('invoice') };
};
