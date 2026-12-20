import { amountNumber } from '~/lib/money.ts';

export const reportAmount = (amount: number | null, currency: string) =>
  amount === null ? null : amountNumber(amount, currency);
