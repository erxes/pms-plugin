import { EbarimtReceiptStatus, PrintedReceipt, TaxBuyer } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { folioPayments, folios } from '#/db/schema/folios.ts';
import { recordAudit } from '#/db/outbox.ts';
import { fail, found } from '#/lib/errors.ts';
import { fromCore } from '#/lib/coreErrors.ts';
import { ofCheckOr, rightOrCheckPay } from '#/modules/access/checkFolio.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { callsCore, reads, readsCore } from '#/orpc.ts';
import { Id } from '#/lib/validation.ts';
import { logger } from '#/runtime/logger.ts';
import { FolioPayment, loadPayment } from '../models/model.ts';
import { issuesReceipts } from '../services/gateways.ts';
import { askAgain, queuePaymentReceipt, syncPaymentReceipt } from '../services/paymentReceipts.ts';
import { receiptable } from '../services/receiptGroups.ts';
import { invoiceOf } from './invoicePayments.ts';

/**
 * A folio payment's eBarimt receipt, as core issued it; core sends dates as ISO strings. Core
 * lists no lottery number: only a printed receipt carries it.
 */
const Receipt = z.object({
  id: z.string(),
  // Null for a receipt core recorded without an invoice of its own.
  invoiceId: z.string().nullable(),
  kind: z.enum(['put', 'return']),
  status: EbarimtReceiptStatus,
  buyerType: z.string().nullable(),
  customerTin: z.string().nullable(),
  customerName: z.string().nullable(),
  consumerNo: z.string().nullable(),
  totalAmount: z.int(),
  totalVat: z.int(),
  totalCityTax: z.int(),
  billId: z.string().nullable(),
  billDate: z.string().nullable(),
  qrData: z.string().nullable(),
  error: z.string().nullable(),
  inactiveAt: z.string().nullable(),
  createdAt: z.string(),
});

/** The folio's receipts, newest first: the active one has no `inactiveAt`. */
const list = readsCore(rightOrCheckPay(PERMISSIONS.folioView))
  .use(ofRecord('folio', 'folioId'))
  .use(ofCheckOr(PERMISSIONS.folioView, 'folio', 'folioId'))
  .route({
    summary:
      "List a folio's eBarimt tax receipts from core, newest first; the active one has no inactiveAt",
  })
  .input(Within.extend({ folioId: Id }))
  .output(z.array(Receipt))
  .handler(async ({ input, context: { member } }) => {
    const page = await core
      .forOrg(member.orgId)
      .ebarimt.receipts({ referenceId: input.folioId, limit: 100 });

    return page.data;
  });

/** Who a payment's receipt is for, or that it gets none: core replaces or returns an issued one. */
const setBuyer = callsCore(PERMISSIONS.paymentManage)
  .use(ofRecord('payment', 'paymentId'))
  .route({
    summary:
      "Set who a gateway payment's eBarimt receipt is for, or turn it off; core reissues or returns it",
  })
  .input(
    Within.extend({
      paymentId: Id,
      taxBuyer: TaxBuyer.optional(),
      taxReceipt: z.boolean().optional(),
    }),
  )
  .output(z.object({ ok: z.literal(true) }))
  .handler(async ({ input, context: { member } }) => {
    const { payment, invoiceId } = await invoiceOf(member.orgId, input.paymentId);

    await core.forOrg(member.orgId).ebarimt.setBuyer({
      invoiceId,
      taxBuyer: input.taxBuyer,
      taxReceipt: input.taxReceipt,
    });
    await withOrg(member.orgId, (tx) =>
      recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'pms.folio.receipt_buyer_changed',
        targetType: 'folio',
        targetId: payment.folioId,
        changes: { paymentId: payment.id, taxBuyer: input.taxBuyer, taxReceipt: input.taxReceipt },
      }),
    );

    return { ok: true as const };
  });

/**
 * Sends a failed receipt again: a gateway payment's, or one issued from payments taken at the
 * desk. Core sends it from a job; `requestedAt` is when it was asked, so a failed try made
 * before then is one this replaces. Payments taken at the desk also wait from then.
 */
const resend = callsCore(rightOrCheckPay(PERMISSIONS.paymentManage))
  .use(ofRecord('payment', 'paymentId'))
  .use(ofCheckOr(PERMISSIONS.paymentManage, 'payment', 'paymentId'))
  .route({
    summary: "Send a payment's failed eBarimt receipt to the tax service again through core",
  })
  .input(Within.extend({ paymentId: Id }))
  .output(z.object({ ok: z.literal(true), requestedAt: z.date() }))
  .handler(async ({ input, context: { member } }) => {
    const payment = await withOrg(member.orgId, (tx) => loadPayment(tx, input.paymentId));
    const invoiceId = payment.invoiceId ?? payment.receiptInvoiceId;

    if (!invoiceId) {
      throw fail('NOT_RECEIPTABLE', 'This payment has no eBarimt receipt to send again');
    }

    const requestedAt = new Date();

    await core.forOrg(member.orgId).ebarimt.sync({ invoiceId });

    // Only a receipt PMS asked for: a gateway invoice's receipt is core's own.
    if (!payment.invoiceId) {
      await withOrg(member.orgId, (tx) => askAgain(tx, payment.receiptGroupId, requestedAt));
    }

    return { ok: true as const, requestedAt };
  });

/**
 * Where each of a folio's payments is with its eBarimt receipt, from PMS alone, and the server's
 * time: read again while a receipt is on its way, as `folio.get` is too much to read that often.
 */
const states = reads(rightOrCheckPay(PERMISSIONS.folioView))
  .use(ofRecord('folio', 'folioId'))
  .use(ofCheckOr(PERMISSIONS.folioView, 'folio', 'folioId'))
  .route({
    summary:
      "Get where each of a folio's payments is with its eBarimt receipt, from PMS, and the server time",
  })
  .input(Within.extend({ folioId: Id }))
  .output(
    z.object({
      now: z.date(),
      payments: z.array(
        FolioPayment.pick({
          id: true,
          receiptGroupId: true,
          receiptRequestedAt: true,
          receiptInvoiceId: true,
          receiptError: true,
        }),
      ),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const [folio] = await tx
      .select({ id: folios.id })
      .from(folios)
      .where(eq(folios.id, input.folioId));

    found(folio, 'folio');

    const payments = await tx
      .select({
        id: folioPayments.id,
        receiptGroupId: folioPayments.receiptGroupId,
        receiptRequestedAt: folioPayments.receiptRequestedAt,
        receiptInvoiceId: folioPayments.receiptInvoiceId,
        receiptError: folioPayments.receiptError,
      })
      .from(folioPayments)
      .where(eq(folioPayments.folioId, input.folioId))
      .orderBy(asc(folioPayments.createdAt), asc(folioPayments.id));

    return { now: new Date(), payments };
  });

/**
 * Whether core issues the eBarimt of the folio's gateway payments once paid: a tögrög folio
 * whose property's config, else the organisation's default, is on. Otherwise none comes.
 */
const issuer = readsCore(rightOrCheckPay(PERMISSIONS.folioView))
  .use(ofRecord('folio', 'folioId'))
  .use(ofCheckOr(PERMISSIONS.folioView, 'folio', 'folioId'))
  .route({
    summary:
      "Get whether core issues eBarimt receipts for a folio's payments: an active eBarimt config and tögrög",
  })
  .input(Within.extend({ folioId: Id }))
  .output(z.object({ issues: z.boolean() }))
  .handler(async ({ input, context: { member } }) => ({
    issues: await issuesReceipts(member.orgId, input.folioId),
  }));

/** Core's refusal of a printed or emailed receipt, as the member can act on it. */
const receiptFailed = (error: unknown): never => {
  if (error instanceof ORPCError) {
    if (error.code === 'RECEIPT_NOT_PRINTABLE') {
      throw fail('RECEIPT_NOT_PRINTABLE', 'Only an issued receipt that is still in force prints');
    }

    if (error.code === 'EBARIMT_NOT_SET_UP') {
      throw fail('EBARIMT_NOT_SET_UP', 'eBarimt is not set up in erxes');
    }
  }

  return fromCore('eBarimt', 'receipt')(error);
};

/** A receipt not issued for the folio is `NOT_FOUND`, so one folio never reaches another's. */
type Ebarimt = ReturnType<typeof core.forOrg>['ebarimt'];

const assertOnFolio = async (
  ebarimt: Ebarimt,
  folioId: string,
  id: string,
  cursor?: string,
): Promise<void> => {
  const page = await ebarimt.receipts({ referenceId: folioId, limit: 100, cursor });

  if (page.data.some((receipt) => receipt.id === id)) return;

  const next = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;

  if (next === null) {
    throw fail('NOT_FOUND', 'No such receipt on this folio', { record: 'receipt' });
  }

  return assertOnFolio(ebarimt, folioId, id, next);
};

/** An issued receipt as a whole HTML page, in the organisation's print template. */
const print = readsCore(rightOrCheckPay(PERMISSIONS.folioView))
  .use(ofRecord('folio', 'folioId'))
  .use(ofCheckOr(PERMISSIONS.folioView, 'folio', 'folioId'))
  .route({
    summary:
      "Get one of a folio's issued eBarimt receipts as a full HTML page in the organisation's print template",
  })
  .input(Within.extend({ folioId: Id, id: Id }))
  .output(PrintedReceipt)
  .handler(async ({ input, context: { member } }) => {
    const ebarimt = core.forOrg(member.orgId).ebarimt;

    await assertOnFolio(ebarimt, input.folioId, input.id);

    return ebarimt.printReceipt({ id: input.id }).catch(receiptFailed);
  });

/** Emails one of the folio's issued receipts, its QR code inline. */
const email = callsCore(PERMISSIONS.paymentManage)
  .use(ofRecord('folio', 'folioId'))
  .route({
    summary:
      "Email one of a folio's issued eBarimt receipts, QR code inline, to an address through core",
  })
  .input(Within.extend({ id: Id, folioId: Id, to: z.email().max(320) }))
  .output(z.object({ ok: z.literal(true) }))
  .handler(async ({ input, context: { member } }) => {
    const ebarimt = core.forOrg(member.orgId).ebarimt;

    await assertOnFolio(ebarimt, input.folioId, input.id);
    await ebarimt.emailReceipt({ id: input.id, to: input.to }).catch(receiptFailed);
    await withOrg(member.orgId, (tx) =>
      recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'pms.folio.receipt_emailed',
        targetType: 'folio',
        targetId: input.folioId,
        changes: { receiptId: input.id, to: input.to },
      }),
    );

    return { ok: true as const };
  });

/**
 * Issues the eBarimt receipt of a payment taken at the desk, with the others taken with it, now:
 * one recorded before receipts came from payments, or one core refused. An issued receipt is
 * brought in step with what its payments still hold, as after a refund core missed, even when the
 * payment itself was refunded or removed. A receipt in step is kept, so asking twice is safe.
 */
const issue = callsCore(rightOrCheckPay(PERMISSIONS.paymentManage))
  .use(ofRecord('payment', 'paymentId'))
  .use(ofCheckOr(PERMISSIONS.paymentManage, 'payment', 'paymentId'))
  .route({
    summary:
      'Issue the eBarimt receipt of a cash, card or bank transfer payment through core, once',
  })
  .input(Within.extend({ paymentId: Id }))
  .output(FolioPayment)
  .handler(async ({ input, context: { member } }) => {
    const { receiptGroupId } = await withOrg(member.orgId, async (tx) => {
      const payment = await loadPayment(tx, input.paymentId);

      const [folio] = await tx
        .select({ currency: folios.currency })
        .from(folios)
        .where(eq(folios.id, payment.folioId));

      // An issued receipt can always be brought in step again, as after a refund core missed.
      if (!payment.receiptInvoiceId && !receiptable(payment, found(folio, 'folio'))) {
        throw fail('NOT_RECEIPTABLE', 'This payment does not get an eBarimt receipt');
      }

      await queuePaymentReceipt(tx, member.orgId, payment.receiptGroupId);
      await askAgain(tx, payment.receiptGroupId, new Date());

      return payment;
    });

    // Core not answering leaves the payment being issued: the queued job tries again.
    await syncPaymentReceipt(member.orgId, { receiptGroupId }).catch((error: unknown) => {
      logger.warn(
        { err: error, orgId: member.orgId, receiptGroupId },
        'a payment receipt waits for its job to retry',
      );

      return 0;
    });

    return withOrg(member.orgId, (tx) => loadPayment(tx, input.paymentId));
  });

export const receiptProcedures = { list, states, issuer, setBuyer, resend, print, email, issue };
