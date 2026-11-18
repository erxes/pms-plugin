import { type Invoice, TaxBuyer } from '@erxes/core-contract';
import { count, eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import { PAYMENT_METHODS } from '#/db/schema/property.ts';
import { callsCore, writes } from '#/orpc.ts';
import { settingsOf } from '../settings/settings.ts';
import { Id, Money, Short } from '../shared.ts';
import {
  assertOpen,
  balanceChanged,
  FolioPayment,
  type FolioRow,
  lockFolio,
  paymentColumns,
  totalOf,
} from './model.ts';
import { announcePayment } from './announce.ts';
import { fail, found } from '#/errors.ts';

export const INVOICE_REFERENCE = 'pms_folio';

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

export const syncInvoice = async (
  orgOf: string,
  invoice: Invoice,
  actorUserId: string | null = null,
) =>
  withOrg(orgOf, async (tx) => {
    const settled = invoice.status === 'paid' || invoice.status === 'refunded';

    const [before] = await tx
      .select({ refundedAmount: folioPayments.refundedAmount })
      .from(folioPayments)
      .where(eq(folioPayments.invoiceId, invoice.id));

    const [payment] = await tx
      .update(folioPayments)
      .set({
        status: invoice.status,
        paidAmount: settled ? (invoice.paidAmount ?? 0) : 0,
        refundedAmount: invoice.refundedAmount,
      })
      .where(eq(folioPayments.invoiceId, invoice.id))
      .returning(paymentColumns);

    if (!payment) return undefined;

    const folio = await lockFolio(tx, payment.folioId);

    await balanceChanged(tx, folio, {
      orgId: orgOf,
      reason: `Payment ${payment.status}`,
      actorUserId,
      dedupeKey: `payment:${payment.id}:${payment.status}:${payment.paidAmount}:${payment.refundedAmount}`,
    });
    await announcePayment(tx, folio, payment, {
      orgId: orgOf,
      receivedBy: null,
      refundedBy: actorUserId,
      refundedBefore: before?.refundedAmount ?? 0,
    });

    return payment;
  });

interface InvoiceAsked {
  amount: number;
  /** The same for a double press or a retry of one attempt (`invoiceKey`): core returns its invoice. */
  dedupeKey: string;
  expiresInMinutes?: number;
  taxBuyer?: z.infer<typeof TaxBuyer>;
  taxReceipt?: boolean;
}

type InvoicedFolio = Pick<FolioRow, 'id' | 'number' | 'currency' | 'reservationId'>;

/**
 * The dedupe key of the next invoice for `amount` on a locked folio: its payments so far name
 * the attempt. Presses before the invoice is saved share it; once it is saved, or it ends,
 * the next request is a new attempt.
 */
export const invoiceKey = async (tx: Tx, folio: Pick<FolioRow, 'id'>, amount: number) => {
  const [made] = await tx
    .select({ payments: count() })
    .from(folioPayments)
    .where(eq(folioPayments.folioId, folio.id));

  return `${INVOICE_REFERENCE}:${folio.id}:${made?.payments ?? 0}:${amount}`;
};

/** A core invoice for `amount` on the folio. Call it outside any transaction. */
export const createFolioInvoice = (orgId: string, folio: InvoicedFolio, asked: InvoiceAsked) =>
  core.forOrg(orgId).payments.createInvoice({
    amount: asked.amount,
    currency: folio.currency,
    description: `Folio ${folio.number}`,
    referenceType: INVOICE_REFERENCE,
    referenceId: folio.id,
    dedupeKey: asked.dedupeKey,
    metadata: { folioId: folio.id, number: folio.number, reservationId: folio.reservationId },
    expiresInMinutes: asked.expiresInMinutes,
    taxBuyer: asked.taxBuyer,
    taxReceipt: asked.taxReceipt,
  });

/**
 * Keeps a core invoice as a pending payment on the folio until core says it is paid. Core
 * answers a repeated attempt with the same invoice, which is kept once.
 */
export const saveInvoice = async (
  tx: Tx,
  member: { orgId: string; userId: string },
  folioId: string,
  invoice: Pick<Invoice, 'id' | 'amount'>,
) => {
  await tx
    .insert(folioPayments)
    .values({
      orgId: member.orgId,
      folioId,
      method: 'invoice',
      invoiceId: invoice.id,
      amount: invoice.amount,
      createdBy: member.userId,
    })
    .onConflictDoNothing();

  const [saved] = await tx
    .select(paymentColumns)
    .from(folioPayments)
    .where(eq(folioPayments.invoiceId, invoice.id));

  return found(saved, 'payment');
};

/** What the payer sees of an invoice: how to pay it and until when. */
export const payable = (invoice: Pick<Invoice, 'expiresAt' | 'payment'>) => ({
  expiresAt: invoice.expiresAt,
  qrImage: invoice.payment.qrImage,
  shortUrl: invoice.payment.shortUrl,
  links: invoice.payment.links,
});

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
    }),
  )
  .output(PaymentRequest)
  .handler(async ({ input, context: { member } }) => {
    const { folio, amount, dedupeKey } = await withOrg(member.orgId, async (tx) => {
      const locked = await lockFolio(tx, input.folioId);

      assertOpen(locked);
      await assertMethodOn(tx, member.orgId, 'invoice');

      const due = (await totalOf(tx, locked.id)).balance;
      const asked = input.amount ?? due;

      if (asked < 1 || asked > due) {
        throw fail('NOTHING_DUE', 'That is more than what is left to pay', { due });
      }

      return { folio: locked, amount: asked, dedupeKey: await invoiceKey(tx, locked, asked) };
    });

    const invoice = await createFolioInvoice(member.orgId, folio, { ...input, amount, dedupeKey });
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
    }),
  )
  .output(FolioPayment)
  .handler(async ({ input, context: { tx, member } }) => {
    const folio = await lockFolio(tx, input.folioId);

    assertOpen(folio);
    await assertMethodOn(tx, member.orgId, input.method);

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

    await balanceChanged(tx, folio, {
      orgId: member.orgId,
      reason: `Payment recorded (${input.method.replace('_', ' ')})`,
      actorUserId: member.userId,
    });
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
    const payment = await loadPayment(tx, input.paymentId);
    const folio = await lockFolio(tx, payment.folioId);

    assertOpen(folio);

    if (payment.method === 'invoice') {
      throw fail('USE_REFUND', 'A gateway payment is refunded, not removed');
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

const refresh = callsCore(PERMISSIONS.folioView)
  .input(z.object({ paymentId: Id }))
  .output(FolioPayment)
  .handler(async ({ input, context: { member } }) => {
    const { invoiceId } = await invoiceOf(member.orgId, input.paymentId);
    const invoice = await core.forOrg(member.orgId).payments.getInvoice({ id: invoiceId });

    return found(await syncInvoice(member.orgId, invoice, member.userId), 'payment');
  });

export const paymentProcedures = { request, record, cancelRecorded, refund, refresh };
