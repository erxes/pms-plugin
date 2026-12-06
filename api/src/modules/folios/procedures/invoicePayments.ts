import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { fail, found } from '#/lib/errors.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { Id, Money } from '#/lib/validation.ts';
import { callsCore } from '#/orpc.ts';
import { FolioPayment, loadPayment } from '../models/model.ts';
import { syncInvoice } from '../services/invoices.ts';

export const invoiceOf = async (orgOf: string, paymentId: string) => {
  const payment = await withOrg(orgOf, (tx) => loadPayment(tx, paymentId));

  if (!payment.invoiceId) {
    throw fail('NOT_AN_INVOICE', 'This payment was recorded by hand');
  }

  return { payment, invoiceId: payment.invoiceId };
};

const refund = callsCore(PERMISSIONS.paymentManage)
  .use(ofRecord('payment', 'paymentId'))
  .route({
    summary:
      'Refund a paid gateway payment through core, all or a minor-unit amount, or mark it refunded by hand',
  })
  .input(
    Within.extend({
      paymentId: Id,
      amount: Money.min(1).optional(),
      reason: z.string().trim().min(1).max(255),
      manual: z.boolean().default(false),
    }),
  )
  .output(FolioPayment)
  .handler(async ({ input, context: { member } }) => {
    const { payment, invoiceId } = await invoiceOf(member.orgId, input.paymentId);

    if (payment.status !== 'paid')
      throw fail('WRONG_STATUS', 'Only a paid payment can be refunded', { status: payment.status });

    const { invoice } = await core.forOrg(member.orgId).payments.refund({
      id: invoiceId,
      amount: input.amount,
      reason: input.reason,
      manual: input.manual,
      dedupeKey: `${payment.id}:${payment.refundedAmount}:${input.amount ?? 'rest'}`,
    });

    return found(await syncInvoice(member.orgId, invoice, member.userId), 'payment');
  });

const refresh = callsCore(PERMISSIONS.paymentManage)
  .use(ofRecord('payment', 'paymentId'))
  .route({
    summary: "Re-read a gateway payment's invoice from core and update its status on the folio",
  })
  .input(Within.extend({ paymentId: Id }))
  .output(FolioPayment)
  .handler(async ({ input, context: { member } }) => {
    const { invoiceId } = await invoiceOf(member.orgId, input.paymentId);
    const invoice = await core.forOrg(member.orgId).payments.getInvoice({ id: invoiceId });

    return found(await syncInvoice(member.orgId, invoice, member.userId), 'payment');
  });

export const invoicePaymentProcedures = { refund, refresh };
