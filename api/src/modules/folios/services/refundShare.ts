import { fail } from '#/lib/errors.ts';
import { convert } from '#/lib/money.ts';
import type { FolioPaymentRow, FolioRow } from '../models/model.ts';
import { foreignLeft } from '../rules/foreignCash.ts';

type Asked = { amount: number; method?: string | undefined };

/**
 * What a refund takes off a payment. Foreign cash goes back in its own currency at the payment's
 * rate, never more than the folio kept after the change; the last of it takes exactly the rest, so nothing is left
 * over by rounding.
 */
export const refundShare = (
  folio: Pick<FolioRow, 'currency'>,
  payment: FolioPaymentRow,
  { amount, method }: Asked,
) => {
  if (payment.method === 'invoice') {
    throw fail('USE_REFUND', 'A gateway payment is refunded through the gateway');
  }

  if (payment.status !== 'paid') {
    throw fail('WRONG_STATUS', 'Only a paid payment can be refunded', { status: payment.status });
  }

  const rest = payment.paidAmount - payment.refundedAmount;
  const { currency, foreignAmount, rate } = payment;

  if (currency === null || foreignAmount === null || rate === null) {
    if (amount > rest) {
      throw fail('REFUND_TOO_MUCH', 'That is more than this payment holds', { left: rest });
    }

    return { amount, foreignRefunded: 0, drawer: { currency: null, amount: -amount } };
  }

  if (method !== undefined && method !== 'cash') {
    throw fail('FOREIGN_CASH_ONLY', 'Foreign cash is handed back in cash');
  }

  const left = foreignLeft(payment);

  if (amount > left) {
    throw fail('REFUND_TOO_MUCH', 'That is more than this payment holds', { left, currency });
  }

  return {
    amount:
      amount === left ? rest : Math.min(convert(amount, currency, rate, folio.currency), rest),
    foreignRefunded: payment.foreignRefunded + amount,
    drawer: { currency, amount: -amount },
  };
};
