import { createHash } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { dayCloses } from '#/db/schema/dayCloses.ts';
import { folioItems, folioPayments } from '#/db/schema/folios.ts';
import { found, fail } from '#/lib/errors.ts';
import { MISSING, propertyOfRecord, type OwnedKind } from '#/modules/access/records.ts';
import { assertInOutlet } from '#/modules/access/scope.ts';
import { latestClose } from '#/modules/days/services/audit.ts';
import {
  type FolioPaymentRow,
  type FolioRow,
  loadPayment,
  lockFolio,
} from '#/modules/folios/models/model.ts';
import { loadItem } from '#/modules/folios/procedures/charges.ts';
import { lockReservation } from '#/modules/reservations/models/model.ts';
import { linesOf, lockOpenCheck } from '#/modules/restaurant/models/model.ts';
import { needs } from '#/orpc.ts';
import type { ApprovalAction } from './actions.ts';

const revision = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

// A refund, void or adjustment depends on the folio's state and the payments' money, never on
// what moves on its own while a request waits: the eBarimt receipt answering, a timestamp, or the
// running total of reductions taken without approval.
const folioState = ({ id, status, currency }: FolioRow) => ({ id, status, currency });

const paymentMoney = {
  id: folioPayments.id,
  folioId: folioPayments.folioId,
  method: folioPayments.method,
  status: folioPayments.status,
  amount: folioPayments.amount,
  paidAmount: folioPayments.paidAmount,
  refundedAmount: folioPayments.refundedAmount,
  currency: folioPayments.currency,
  foreignAmount: folioPayments.foreignAmount,
  foreignRefunded: folioPayments.foreignRefunded,
  rate: folioPayments.rate,
} satisfies Partial<Record<keyof FolioPaymentRow, unknown>>;

// Check access before loading balances or reporting anything about the target's state.
export const targetRevision = async (
  tx: Tx,
  propertyId: string,
  action: ApprovalAction,
  requester?: PluginMember,
) => {
  const authorize = async (
    kind: OwnedKind,
    id: string,
    permission: Parameters<typeof needs>[1],
  ) => {
    if (requester) needs(requester, permission, 'ask for this');

    if ((await propertyOfRecord(tx, kind, id)) !== propertyId) found(undefined, MISSING[kind]);
  };

  switch (action.type) {
    case 'reservation.discount':
      await authorize('reservation', action.reservationId, PERMISSIONS.reservationManage);

      if (requester) needs(requester, PERMISSIONS.priceOverride, 'change the discount');

      return revision(await lockReservation(tx, action.reservationId));
    case 'check.discount':
    case 'check.void': {
      await authorize(
        'check',
        action.checkId,
        action.type === 'check.void' ? PERMISSIONS.checkWork : PERMISSIONS.checkDiscount,
      );
      const check = await lockOpenCheck(tx, action.checkId);

      if (requester) await assertInOutlet(tx, requester, check.outletId);

      return revision([check, await linesOf(tx, check.id)]);
    }

    case 'payment.gatewayRefund':
    case 'payment.refund': {
      await authorize('payment', action.paymentId, PERMISSIONS.paymentManage);
      const payment = await loadPayment(tx, action.paymentId);
      const folio = await lockFolio(tx, payment.folioId);

      const money = await tx
        .select(paymentMoney)
        .from(folioPayments)
        .where(eq(folioPayments.id, payment.id));

      return revision([folioState(folio), money]);
    }

    case 'charge.void': {
      await authorize('folioItem', action.itemId, PERMISSIONS.folioAdjust);
      const folio = await lockFolio(tx, (await loadItem(tx, action.itemId)).folioId);
      const item = await loadItem(tx, action.itemId);

      if (item.folioId !== folio.id)
        throw fail('WRONG_STATUS', 'Charge moved', { status: 'changed' });

      return revision([folioState(folio), item]);
    }

    case 'day.reopen': {
      if (requester) needs(requester, PERMISSIONS.dayReopen, 'ask for this');

      const [close] = await tx
        .select({ propertyId: dayCloses.propertyId })
        .from(dayCloses)
        .where(eq(dayCloses.id, action.closeId));

      if (close?.propertyId !== propertyId) found(undefined, 'day_close');

      return revision(await latestClose(tx, action.closeId));
    }

    case 'folio.adjust': {
      await authorize('folio', action.folioId, PERMISSIONS.folioAdjust);
      const folio = await lockFolio(tx, action.folioId);

      const items = await tx
        .select({ id: folioItems.id, updatedAt: folioItems.updatedAt })
        .from(folioItems)
        .where(eq(folioItems.folioId, folio.id))
        .orderBy(folioItems.id);

      const payments = await tx
        .select(paymentMoney)
        .from(folioPayments)
        .where(eq(folioPayments.folioId, folio.id))
        .orderBy(folioPayments.id);

      return revision([folioState(folio), items, payments]);
    }
  }
};
