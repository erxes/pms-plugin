import { TaxBuyer } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import { PAYMENT_METHODS } from '#/db/schema/property.ts';
import { callsCore, writes } from '#/orpc.ts';
import { logger } from '#/runtime/logger.ts';
import { Currency, Id, IdempotencyKey, Money, Short } from '#/lib/validation.ts';
import {
  assertOpen,
  FolioPayment,
  loadPayment,
  lockFolio,
  paymentColumns,
} from '../models/model.ts';
import { balanceChanged, totalOf } from '../services/balances.ts';
import { assertMethodOn, recordPayment, refundPayment } from '../services/record.ts';
import { createFolioInvoice, invoiceKey, payable, saveInvoice } from '../services/invoices.ts';
import { fail, found } from '#/lib/errors.ts';
import { ofCheckOr, rightOrCheckPay } from '#/modules/access/checkFolio.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { refundShare } from '#/modules/folios/services/refundShare.ts';
import { takeOffWithinLimit } from '#/modules/approvals/services/gate.ts';
import { requireShift, reverseRemoval } from '#/modules/shifts/services/shifts.ts';
import { issuesReceipts, paymentChoiceOf, routeInvoice } from '../services/gateways.ts';
import { queuePaymentReceipt } from '../services/paymentReceipts.ts';
import { recordForeignCash } from '../services/foreign.ts';
import { foreignCashProcedures } from './foreignCash.ts';
import { gatewayProcedures } from './gateways.ts';
import { invoicePaymentProcedures } from './invoicePayments.ts';
import { folioReason } from '#/manifest/summaries.ts';

const PaymentRequest = FolioPayment.extend({
  /** The gateway core made the invoice at, so the desk can tell its test gateway apart. */
  gatewayId: Id.nullable(),
  qrImage: z.string().nullable(),
  shortUrl: z.string().nullable(),
  links: z.array(z.object({ name: z.string(), logo: z.string().nullable(), link: z.string() })),
});

const request = callsCore(rightOrCheckPay(PERMISSIONS.paymentManage))
  .use(ofRecord('folio', 'folioId'))
  .use(ofCheckOr(PERMISSIONS.paymentManage, 'folio', 'folioId'))
  .route({
    summary:
      'Create a core payment invoice for a folio balance (minor units) and return its QR code and links',
  })
  .input(
    Within.extend({
      folioId: Id,
      amount: Money.min(1).optional(),
      expiresInMinutes: z
        .int()
        .min(1)
        .max(60 * 24 * 7)
        .optional(),
      // Who the eBarimt receipt is for, when core issues one.
      taxBuyer: TaxBuyer.optional(),
      // False: no receipt for this payment.
      taxReceipt: z.boolean().optional(),
      // One of the gateways the folio's property offers (any active one when it offers none);
      // without it, the property's first, else core's default.
      gatewayId: Id.optional(),
    }),
  )
  .output(PaymentRequest)
  .handler(async ({ input, context: { member } }) => {
    const { folio, amount, dedupeKey, choice } = await withOrg(member.orgId, async (tx) => {
      const locked = await lockFolio(tx, input.folioId);

      assertOpen(locked);
      await assertMethodOn(tx, locked.propertyId, 'invoice');

      const due = (await totalOf(tx, locked.id)).balance;
      const asked = input.amount ?? due;

      if (asked < 1 || asked > due) {
        throw fail('NOTHING_DUE', 'That is more than what is left to pay', { due });
      }

      return {
        folio: locked,
        amount: asked,
        dedupeKey: await invoiceKey(tx, locked, asked),
        choice: await paymentChoiceOf(tx, locked.propertyId),
      };
    });

    const route = await routeInvoice(member.orgId, choice, input);

    const invoice = await createFolioInvoice(member.orgId, folio, {
      ...input,
      ...route,
      amount,
      // Concurrent requests with different receipt choices can go to different accounts.
      dedupeKey:
        input.taxReceipt === false ? `${dedupeKey}:no-receipt:${route.gatewayId ?? ''}` : dedupeKey,
    }).catch(configOffFailed);

    const payment = await withOrg(member.orgId, (tx) => saveInvoice(tx, member, folio.id, invoice));

    return { ...payment, ...payable(invoice), gatewayId: invoice.gatewayId };
  });

/** Core refuses a receipt on the property's eBarimt config while it is turned off. */
const configOffFailed = (error: unknown): never => {
  if (error instanceof ORPCError && error.code === 'EBARIMT_CONFIG_OFF') {
    throw fail(
      'EBARIMT_CONFIG_OFF',
      'The property’s eBarimt config is turned off in erxes: turn it on, pick another, or ask for no receipt',
    );
  }

  throw error;
};

/**
 * Whether core issues the folio's receipts; when core can't say, the payment is still taken and
 * its receipt queued, so the job asks again.
 */
const issuesReceiptsOrAsk = (orgId: string, folioId: string) =>
  issuesReceipts(orgId, folioId).catch((error: unknown) => {
    logger.warn({ err: error, orgId, folioId }, 'could not read the eBarimt config for a payment');

    return true;
  });

const record = callsCore(PERMISSIONS.paymentManage)
  .use(ofRecord('folio', 'folioId'))
  .route({
    summary:
      'Record a cash, card, bank transfer or other payment on an open folio; amount in minor units',
  })
  .input(
    Within.extend({
      folioId: Id,
      method: z.enum(PAYMENT_METHODS).exclude(['invoice']),
      // Cash in another currency the property takes; `amount` is then in that currency.
      currency: Currency.optional(),
      amount: Money.min(1),
      // Folio-currency change handed back for foreign cash.
      change: Money.default(0),
      reference: Short.default(''),
      // The same for a double press of one payment: it is recorded once.
      idempotencyKey: IdempotencyKey.optional(),
    }),
  )
  .output(FolioPayment)
  .handler(async ({ input: { folioId, currency, change, ...payment }, context: { member } }) => {
    // Asked of core before the folio is locked: without an eBarimt config no receipt is queued.
    const issues =
      currency === undefined ? await issuesReceiptsOrAsk(member.orgId, folioId) : false;

    return withOrg(member.orgId, async (tx) => {
      const folio = await lockFolio(tx, folioId);
      const shift = await requireShift(tx, member, folio.propertyId);

      if (currency === undefined) {
        // Change is only counted for foreign cash; in our currency the net amount is recorded.
        if (change > 0) throw fail('CHANGE_TOO_MUCH', 'Record the net amount instead', { max: 0 });

        return recordPayment(tx, member, folio, payment, { shift, issues });
      }

      if (payment.method !== 'cash') {
        throw fail('FOREIGN_CASH_ONLY', 'Only cash is taken in another currency');
      }

      return recordForeignCash(tx, member, folio, { ...payment, currency, change }, { shift });
    });
  });

const cancelRecorded = writes(PERMISSIONS.paymentManage)
  .use(ofRecord('payment', 'paymentId'))
  .route({
    summary: 'Remove a hand-recorded payment with no refunds from an open folio, with a reason',
  })
  .input(Within.extend({ paymentId: Id, reason: Short.min(1) }))
  .output(FolioPayment)
  .handler(async ({ input, context: { tx, member } }) => {
    const folio = await lockFolio(tx, (await loadPayment(tx, input.paymentId)).folioId);
    const payment = await loadPayment(tx, input.paymentId);

    assertOpen(folio);

    if (payment.method === 'invoice') {
      throw fail('USE_REFUND', 'A gateway payment is refunded, not removed');
    }

    if (payment.status !== 'paid') {
      throw fail('WRONG_STATUS', 'This payment was already removed', { status: payment.status });
    }

    // Money handed back stays on the record: a payment with a refund is not removed.
    if (payment.refundedAmount > 0) {
      throw fail('HAS_REFUNDS', 'Part of this payment was refunded, so it is kept');
    }

    await reverseRemoval(tx, member, payment.id, await requireShift(tx, member, folio.propertyId));

    const [saved] = await tx
      .update(folioPayments)
      .set({ status: 'cancelled', paidAmount: 0 })
      .where(eq(folioPayments.id, payment.id))
      .returning(paymentColumns);

    // Its receipt, if it was asked for, is returned in core.
    if (payment.receiptRequestedAt) {
      await queuePaymentReceipt(tx, member.orgId, payment.receiptGroupId);
    }

    await balanceChanged(tx, folio, {
      orgId: member.orgId,
      reason: folioReason('Recorded payment removed: {{reason}}', { reason: input.reason }),
      actorUserId: member.userId,
    });
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.folio.payment_removed',
      targetType: 'folio',
      targetId: folio.id,
      targetLabel: folio.number,
      changes: { paymentId: payment.id, amount: payment.amount, reason: input.reason },
    });

    return found(saved, 'payment');
  });

export const RefundInput = Within.extend({
  paymentId: Id,
  amount: Money.min(1),
  reason: Short.min(1),
  method: z.enum(PAYMENT_METHODS).exclude(['invoice']).optional(),
});

/**
 * Records a desk refund; an `approval` skips the limit and pays it from the approver's shift. The payment is
 * read again under the folio's lock, so two refunds cannot both spend what is left.
 */
export const refundAtDesk = async (
  tx: Tx,
  member: PluginMember,
  input: z.infer<typeof RefundInput>,
  approval = false,
) => {
  const folio = await lockFolio(tx, (await loadPayment(tx, input.paymentId)).folioId);

  const payment = await loadPayment(tx, input.paymentId);

  if (!approval) await takeOffWithinLimit(tx, folio, refundShare(folio, payment, input).amount);

  const shift = await requireShift(tx, member, folio.propertyId);

  return refundPayment(tx, member, folio, payment, input, {
    shift,
  });
};

// Money taken at the desk and handed back at the desk, most often a guest's overpaid balance in
// cash. The refund is recorded, never removed, and is at most what the payment still holds.
const refundRecorded = writes(PERMISSIONS.paymentManage)
  .use(ofRecord('payment', 'paymentId'))
  .route({
    summary:
      'Record a desk refund of part or all of a hand-recorded payment; amount in minor units. One above the approval limit is APPROVAL_REQUIRED.',
  })
  .input(RefundInput)
  .output(FolioPayment)
  .handler(({ input, context: { tx, member } }) => refundAtDesk(tx, member, input));

export const paymentProcedures = {
  ...gatewayProcedures,
  ...invoicePaymentProcedures,
  ...foreignCashProcedures,
  request,
  record,
  cancelRecorded,
  refundRecorded,
};
