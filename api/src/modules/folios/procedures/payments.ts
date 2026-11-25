import { TaxBuyer } from '@erxes/core-contract';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import { PAYMENT_METHODS } from '#/db/schema/property.ts';
import { callsCore, writes } from '#/orpc.ts';
import { settingsOf } from '#/modules/settings/procedures/settings.ts';
import { Id, IdempotencyKey, Money, Short } from '#/lib/validation.ts';
import { assertOpen, FolioPayment, lockFolio, paymentColumns } from '../models/model.ts';
import { balanceChanged, totalOf } from '../services/balances.ts';
import { announcePayment } from '../services/announce.ts';
import {
  createFolioInvoice,
  invoiceKey,
  payable,
  saveInvoice,
  syncInvoice,
  voidPendingInvoices,
} from '../services/invoices.ts';
import { fail, found } from '#/lib/errors.ts';
import { paymentChoiceOf, routeInvoice } from '../services/gateways.ts';
import { gatewayProcedures } from './gateways.ts';
import { confirmIfDepositPaid } from '#/modules/website/services/deposits.ts';

const PaymentRequest = FolioPayment.extend({
  qrImage: z.string().nullable(),
  shortUrl: z.string().nullable(),
  links: z.array(z.object({ name: z.string(), logo: z.string().nullable(), link: z.string() })),
});

const METHOD_NAMES = {
  invoice: 'Online payments',
  cash: 'Cash payments',
  card: 'Card payments',
  bank_transfer: 'Bank transfers',
  other: 'Other payments',
} satisfies Record<(typeof PAYMENT_METHODS)[number], string>;

export const assertMethodOn = async (
  tx: Tx,
  org: string,
  method: (typeof PAYMENT_METHODS)[number],
) => {
  const { paymentMethods } = await settingsOf(tx, org);

  if (!paymentMethods.includes(method)) {
    throw fail('METHOD_OFF', `${METHOD_NAMES[method]} are turned off in PMS settings`, { method });
  }
};

const loadPayment = async (tx: Tx, id: string) =>
  found(
    (await tx.select(paymentColumns).from(folioPayments).where(eq(folioPayments.id, id)))[0],
    'payment',
  );

const request = callsCore(PERMISSIONS.paymentManage)
  .input(
    z.object({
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
      await assertMethodOn(tx, member.orgId, 'invoice');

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

    const route = await routeInvoice(member.orgId, choice, input.gatewayId);

    const invoice = await createFolioInvoice(member.orgId, folio, {
      ...input,
      ...route,
      amount,
      dedupeKey,
    });

    const payment = await withOrg(member.orgId, (tx) => saveInvoice(tx, member, folio.id, invoice));

    return { ...payment, ...payable(invoice) };
  });

const record = writes(PERMISSIONS.paymentManage)
  .input(
    z.object({
      folioId: Id,
      method: z.enum(PAYMENT_METHODS).exclude(['invoice']),
      amount: Money.min(1),
      reference: Short.default(''),
      // The same for a double press of one payment: it is recorded once.
      idempotencyKey: IdempotencyKey.optional(),
    }),
  )
  .output(FolioPayment)
  .handler(async ({ input, context: { tx, member } }) => {
    const folio = await lockFolio(tx, input.folioId);

    assertOpen(folio);
    await assertMethodOn(tx, member.orgId, input.method);

    if (input.idempotencyKey) {
      const [recorded] = await tx
        .select(paymentColumns)
        .from(folioPayments)
        .where(
          and(
            eq(folioPayments.folioId, folio.id),
            eq(folioPayments.idempotencyKey, input.idempotencyKey),
          ),
        );

      if (recorded) return recorded;
    }

    const [saved] = await tx
      .insert(folioPayments)
      .values({
        ...input,
        orgId: member.orgId,
        paidAmount: input.amount,
        status: 'paid',
        createdBy: member.userId,
      })
      .returning(paymentColumns);

    const payment = found(saved, 'payment');

    const { balance } = await balanceChanged(tx, folio, {
      orgId: member.orgId,
      reason: `Payment recorded (${input.method.replace('_', ' ')})`,
      actorUserId: member.userId,
    });

    if (balance <= 0) await voidPendingInvoices(tx, member.orgId, folio.id);

    // A website booking's deposit sent by bank transfer, now recorded: it is booked, as when paid online.
    await confirmIfDepositPaid(tx, member.orgId, folio.id);

    await announcePayment(tx, folio, payment, {
      orgId: member.orgId,
      receivedBy: member.userId,
      refundedBy: member.userId,
      refundedBefore: 0,
    });
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.folio.payment_recorded',
      targetType: 'folio',
      targetId: folio.id,
      targetLabel: folio.number,
      changes: { method: input.method, amount: input.amount, reference: input.reference },
    });

    return payment;
  });

const cancelRecorded = writes(PERMISSIONS.paymentManage)
  .input(z.object({ paymentId: Id, reason: Short.min(1) }))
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

    const [saved] = await tx
      .update(folioPayments)
      .set({ status: 'cancelled', paidAmount: 0 })
      .where(eq(folioPayments.id, payment.id))
      .returning(paymentColumns);

    await balanceChanged(tx, folio, {
      orgId: member.orgId,
      reason: `Recorded payment removed: ${input.reason}`,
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

// Money taken at the desk and handed back at the desk, most often a guest's overpaid balance in
// cash. The refund is recorded, never removed, and is at most what the payment still holds.
const refundRecorded = writes(PERMISSIONS.paymentManage)
  .input(z.object({ paymentId: Id, amount: Money.min(1), reason: Short.min(1) }))
  .output(FolioPayment)
  .handler(async ({ input, context: { tx, member } }) => {
    const folio = await lockFolio(tx, (await loadPayment(tx, input.paymentId)).folioId);
    const payment = await loadPayment(tx, input.paymentId);

    assertOpen(folio);

    if (payment.method === 'invoice') {
      throw fail('USE_REFUND', 'A gateway payment is refunded through the gateway');
    }

    if (payment.status !== 'paid') {
      throw fail('WRONG_STATUS', 'Only a paid payment can be refunded', { status: payment.status });
    }

    const left = payment.paidAmount - payment.refundedAmount;

    if (input.amount > left) {
      throw fail('REFUND_TOO_MUCH', 'That is more than this payment holds', { left });
    }

    const refundedAmount = payment.refundedAmount + input.amount;

    const [saved] = await tx
      .update(folioPayments)
      .set({ refundedAmount, status: refundedAmount === payment.paidAmount ? 'refunded' : 'paid' })
      .where(eq(folioPayments.id, payment.id))
      .returning(paymentColumns);

    const refunded = found(saved, 'payment');

    await balanceChanged(tx, folio, {
      orgId: member.orgId,
      reason: `Payment refunded: ${input.reason}`,
      actorUserId: member.userId,
    });
    await announcePayment(tx, folio, refunded, {
      orgId: member.orgId,
      receivedBy: payment.createdBy,
      refundedBy: member.userId,
      refundedBefore: payment.refundedAmount,
    });
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.folio.payment_refunded',
      targetType: 'folio',
      targetId: folio.id,
      targetLabel: folio.number,
      changes: {
        paymentId: payment.id,
        method: payment.method,
        amount: input.amount,
        reason: input.reason,
      },
    });

    return refunded;
  });

export const invoiceOf = async (orgOf: string, paymentId: string) => {
  const payment = await withOrg(orgOf, (tx) => loadPayment(tx, paymentId));

  if (!payment.invoiceId) {
    throw fail('NOT_AN_INVOICE', 'This payment was recorded by hand');
  }

  return { payment, invoiceId: payment.invoiceId };
};

const refund = callsCore(PERMISSIONS.paymentManage)
  .input(
    z.object({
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
  .input(z.object({ paymentId: Id }))
  .output(FolioPayment)
  .handler(async ({ input, context: { member } }) => {
    const { invoiceId } = await invoiceOf(member.orgId, input.paymentId);
    const invoice = await core.forOrg(member.orgId).payments.getInvoice({ id: invoiceId });

    return found(await syncInvoice(member.orgId, invoice, member.userId), 'payment');
  });

export const paymentProcedures = {
  ...gatewayProcedures,
  request,
  record,
  cancelRecorded,
  refundRecorded,
  refund,
  refresh,
};
