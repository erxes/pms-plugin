import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import type { PAYMENT_METHODS } from '#/db/schema/property.ts';
import { settingsOf } from '#/modules/settings/procedures/settings.ts';
import { fail, found } from '#/lib/errors.ts';
import { assertOpen, type FolioRow, paymentColumns } from '../models/model.ts';
import { announcePayment } from './announce.ts';
import { balanceChanged, closeIfSettled } from './balances.ts';
import { voidPendingInvoices } from './invoices.ts';
import { confirmIfDepositPaid } from '#/modules/website/services/deposits.ts';

type Method = (typeof PAYMENT_METHODS)[number];

const METHOD_NAMES = {
  invoice: 'Online payments',
  cash: 'Cash payments',
  card: 'Card payments',
  bank_transfer: 'Bank transfers',
  other: 'Other payments',
} satisfies Record<Method, string>;

export const assertMethodOn = async (tx: Tx, org: string, method: Method) => {
  const { paymentMethods } = await settingsOf(tx, org);

  if (!paymentMethods.includes(method)) {
    throw fail('METHOD_OFF', `${METHOD_NAMES[method]} are turned off in PMS settings`, { method });
  }
};

export interface Recorded {
  method: Exclude<Method, 'invoice'>;
  amount: number;
  reference: string;
  idempotencyKey?: string | undefined;
}

/**
 * Records money taken at the desk on a locked, open folio: once per idempotency key. A walk-in
 * bill has no stay to end, so it closes once it is paid.
 */
export const recordPayment = async (
  tx: Tx,
  member: PluginMember,
  folio: FolioRow,
  input: Recorded,
) => {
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
      folioId: folio.id,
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

  if (!folio.reservationId) await closeIfSettled(tx, folio, member.userId);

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
};
