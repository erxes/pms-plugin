import { toAmountInput, fromAmountInput } from 'erxes-ui';
import { text } from '~/lib/form.ts';
import type { FormProps } from '@/folios/types/paymentForm.ts';

export const cashPointOf = (form: FormData) =>
  text(form, 'cashAt') === 'restaurant' ? 'restaurant' : 'reception';

export const dueOf = (folio: FormProps['folio'], amountDue?: number) =>
  toAmountInput(amountDue ?? Math.max(folio.totals.balance, 0), folio.currency);

export const amountOf = (form: FormData, currency: string) => {
  const value = text(form, 'amount');

  return value ? fromAmountInput(value, currency) : undefined;
};

export const imageOf = (qr: string) =>
  qr.startsWith('data:') || qr.startsWith('http') ? qr : `data:image/png;base64,${qr}`;

/** A gateway payment still waiting for the guest's bank; any other status is final. */
export const isWaiting = (status: string | undefined) => !status || status === 'pending';
