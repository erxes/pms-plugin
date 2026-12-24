import type { PluginMember } from '@erxes/plugin-sdk';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { fail, found } from '#/lib/errors.ts';
import { refusedByCore } from '#/lib/coreErrors.ts';
import { ofCheckOr, rightOrCheckPay } from '#/modules/access/checkFolio.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { giveBack, takeOffWithinLimit } from '#/modules/approvals/services/gate.ts';
import { Id, Money } from '#/lib/validation.ts';
import { callsCore } from '#/orpc.ts';
import { FolioPayment, lockFolio, loadPayment } from '../models/model.ts';
import { syncInvoice } from '../services/invoices.ts';
import { cancelInCore } from '../services/pending.ts';

export const invoiceOf = async (orgOf: string, paymentId: string) => {
  const payment = await withOrg(orgOf, (tx) => loadPayment(tx, paymentId));

  if (!payment.invoiceId) {
    throw fail('NOT_AN_INVOICE', 'This payment was recorded by hand');
  }

  return { payment, invoiceId: payment.invoiceId };
};

export const GatewayRefundInput = Within.extend({
  paymentId: Id,
  amount: Money.min(1).optional(),
  reason: z.string().trim().min(1).max(255),
  manual: z.boolean().default(false),
});

type GatewayRefundInput = z.infer<typeof GatewayRefundInput>;

/** What a gateway refund hands back: the amount asked, else what the payment still holds. */
export const gatewayRefundOf = (
  payment: { paidAmount: number; refundedAmount: number },
  amount: number | undefined,
) => amount ?? payment.paidAmount - payment.refundedAmount;

/**
 * Refunds through core; `approvalId` skips the approval limit, as approving one does. Without
 * one, the refund counts toward the folio's limit first and is given back when core refuses it.
 */
export const refundThroughCore = async (
  member: PluginMember,
  input: GatewayRefundInput,
  approvalId?: string,
) => {
  const { payment, invoiceId } = await invoiceOf(member.orgId, input.paymentId);

  if (!approvalId && payment.status !== 'paid')
    throw fail('WRONG_STATUS', 'Only a paid payment can be refunded', { status: payment.status });

  const taken = approvalId ? 0 : gatewayRefundOf(payment, input.amount);

  if (taken) {
    await withOrg(member.orgId, async (tx) =>
      takeOffWithinLimit(tx, await lockFolio(tx, payment.folioId), taken),
    );
  }

  const refunded = await core
    .forOrg(member.orgId)
    .payments.refund({
      id: invoiceId,
      amount: input.amount,
      reason: input.reason,
      manual: input.manual,
      dedupeKey: approvalId
        ? `approval:${approvalId}`
        : `${payment.id}:${payment.refundedAmount}:${input.amount ?? 'rest'}`,
    })
    .catch(async (error: unknown) => {
      if (taken && refusedByCore(error))
        await withOrg(member.orgId, (tx) => giveBack(tx, payment.folioId, taken));
      throw error;
    });

  return found(await syncInvoice(member.orgId, refunded.invoice, member.userId), 'payment');
};

const refund = callsCore(PERMISSIONS.paymentManage)
  .use(ofRecord('payment', 'paymentId'))
  .route({
    summary:
      'Refund a paid gateway payment through core, all or a minor-unit amount, or mark it refunded by hand. One above the approval limit is APPROVAL_REQUIRED.',
  })
  .input(GatewayRefundInput)
  .output(FolioPayment)
  .handler(({ input, context: { member } }) => refundThroughCore(member, input));

const refresh = callsCore(rightOrCheckPay(PERMISSIONS.paymentManage))
  .use(ofRecord('payment', 'paymentId'))
  .use(ofCheckOr(PERMISSIONS.paymentManage, 'payment', 'paymentId'))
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

/** Paid a moment before, it comes back as paid: core never cancels money it has taken. */
const cancel = callsCore(rightOrCheckPay(PERMISSIONS.paymentManage))
  .use(ofRecord('payment', 'paymentId'))
  .use(ofCheckOr(PERMISSIONS.paymentManage, 'payment', 'paymentId'))
  .route({
    summary:
      'Cancel a gateway payment nobody has paid yet, so its QR code stops working; one already paid comes back as paid',
  })
  .input(Within.extend({ paymentId: Id }))
  .output(FolioPayment)
  .handler(async ({ input, context: { member } }) => {
    const { invoiceId } = await invoiceOf(member.orgId, input.paymentId);
    const invoice = await cancelInCore(member.orgId, invoiceId);

    return found(await syncInvoice(member.orgId, invoice, member.userId), 'payment');
  });

export const invoicePaymentProcedures = { refund, refresh, cancel };
