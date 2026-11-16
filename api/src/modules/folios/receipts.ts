import { EbarimtReceiptStatus, TaxBuyer } from '@erxes/core-contract';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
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

export const receiptProcedures = { list, setBuyer, resend };
