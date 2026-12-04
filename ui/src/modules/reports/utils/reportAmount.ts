import { toAmountInput } from 'erxes-ui';

export const reportAmount = (amount: number | null, currency: string) =>
  amount === null ? null : Number(toAmountInput(amount, currency));
