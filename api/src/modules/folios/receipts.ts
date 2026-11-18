import { EbarimtReceiptStatus, PrintedReceipt, TaxBuyer } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { coreUnavailable, fail } from '#/errors.ts';
import { callsCore } from '#/orpc.ts';
import { Id } from '../shared.ts';
import { invoiceOf } from './payments.ts';

/** A folio payment's eBarimt receipt, as core issued it; core sends dates as ISO strings. */
const Receipt = z.object({
  id: z.string(),
  invoiceId: z.string(),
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
  lottery: z.string().nullable(),
  qrData: z.string().nullable(),
  error: z.string().nullable(),
  inactiveAt: z.string().nullable(),
  createdAt: z.string(),
});

/** The folio's receipts, newest first: the active one has no `inactiveAt`. */
const list = callsCore(PERMISSIONS.folioView)
  .input(z.object({ folioId: Id }))
  .output(z.array(Receipt))
  .handler(async ({ input, context: { member } }) => {
    const page = await core
      .forOrg(member.orgId)
      .ebarimt.receipts({ referenceId: input.folioId, limit: 100 });

    return page.data;
  });

/** Who a payment's receipt is for, or that it gets none: core replaces or returns an issued one. */
const setBuyer = callsCore(PERMISSIONS.paymentManage)
  .input(
    z.object({ paymentId: Id, taxBuyer: TaxBuyer.optional(), taxReceipt: z.boolean().optional() }),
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

/** Sends a failed receipt again. */
const resend = callsCore(PERMISSIONS.paymentManage)
  .input(z.object({ paymentId: Id }))
  .output(z.object({ ok: z.literal(true) }))
  .handler(async ({ input, context: { member } }) => {
    const { invoiceId } = await invoiceOf(member.orgId, input.paymentId);

    return core.forOrg(member.orgId).ebarimt.sync({ invoiceId });
  });

/** Core's refusal of a printed or emailed receipt, as the member can act on it. */
const fromCore = (error: unknown): never => {
  if (error instanceof ORPCError) {
    if (error.code === 'NOT_FOUND') {
      throw fail('NOT_FOUND', 'No such receipt', { record: 'receipt' });
    }

    if (error.code === 'RECEIPT_NOT_PRINTABLE') {
      throw fail('RECEIPT_NOT_PRINTABLE', 'Only an issued receipt that is still in force prints');
    }

    if (error.code === 'EBARIMT_NOT_SET_UP') {
      throw fail('EBARIMT_NOT_SET_UP', 'eBarimt is not set up in erxes');
    }
  }

  throw coreUnavailable('eBarimt', error);
};

/** An issued receipt as a whole HTML page, in the organisation's print template. */
const print = callsCore(PERMISSIONS.folioView)
  .input(z.object({ id: Id }))
  .output(PrintedReceipt)
  .handler(({ input, context: { member } }) =>
    core.forOrg(member.orgId).ebarimt.printReceipt({ id: input.id }).catch(fromCore),
  );

/** Emails one of the folio's issued receipts, its QR code inline. */
const email = callsCore(PERMISSIONS.paymentManage)
  .input(z.object({ id: Id, folioId: Id, to: z.email().max(320) }))
  .output(z.object({ ok: z.literal(true) }))
  .handler(async ({ input, context: { member } }) => {
    const ebarimt = core.forOrg(member.orgId).ebarimt;
    const page = await ebarimt.receipts({ referenceId: input.folioId, limit: 100 });

    if (!page.data.some((receipt) => receipt.id === input.id)) {
      throw fail('NOT_FOUND', 'No such receipt on this folio', { record: 'receipt' });
    }

    await ebarimt.emailReceipt({ id: input.id, to: input.to }).catch(fromCore);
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

export const receiptProcedures = { list, setBuyer, resend, print, email };
