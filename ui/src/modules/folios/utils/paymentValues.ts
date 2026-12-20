import { foreignLeft } from '@pms/api/foreign-cash';
import { toAmountInput, fromAmountInput } from 'erxes-ui';
import { text } from '~/lib/form.ts';
import type { Payment } from '@/folios/types/folio.ts';
import type { FormProps } from '@/folios/types/paymentForm.ts';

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

/** Core's gateway for trying payments out: nothing is charged, core marks its invoice paid. */
const TEST_GATEWAY = 'test';

/** Whether core made the invoice at its test gateway, whose payment the desk completes itself. */
export const atTestGateway = (gateways: { id: string; key: string }[], gatewayId: string | null) =>
  gatewayId !== null && gateways.some((one) => one.id === gatewayId && one.key === TEST_GATEWAY);

type Refundable = Pick<
  Payment,
  | 'amount'
  | 'paidAmount'
  | 'refundedAmount'
  | 'currency'
  | 'foreignAmount'
  | 'foreignRefunded'
  | 'changeGiven'
>;

/**
 * What a payment can still give back (`left`) and what a refund of it offers: the guest's credit,
 * the folio's negative balance, never more than the payment holds, and nothing while the guest is
 * owed nothing. Foreign cash counts both in its own notes, at the rate it was taken.
 */
export const refundOffer = (payment: Refundable, balance: number) => {
  const owed = Math.max(-balance, 0);

  if (payment.currency && payment.foreignAmount !== null) {
    const left = foreignLeft(payment);

    const notes = Math.floor(
      (owed * payment.foreignAmount) / (payment.amount + payment.changeGiven),
    );

    return { left, offered: Math.min(left, notes) };
  }

  const left = payment.paidAmount - payment.refundedAmount;

  return { left, offered: Math.min(left, owed) };
};
