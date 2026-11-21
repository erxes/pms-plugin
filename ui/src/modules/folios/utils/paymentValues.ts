import { toAmountInput, fromAmountInput } from 'erxes-ui';
import type { FolioDetail } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';

export const dueOf = (folio: FolioDetail) =>
  toAmountInput(Math.max(folio.totals.balance, 0), folio.currency);

export const amountOf = (form: FormData, currency: string) => {
  const value = text(form, 'amount');

  return value ? fromAmountInput(value, currency) : undefined;
};

export const imageOf = (qr: string) =>
  qr.startsWith('data:') || qr.startsWith('http') ? qr : `data:image/png;base64,${qr}`;
