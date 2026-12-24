import type { PluginMember } from '@erxes/plugin-sdk';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import type { APPROVAL_KINDS } from '#/db/schema/approvals.ts';
import { DISCOUNT_KINDS } from '#/db/schema/checks.ts';
import { PAYMENT_METHODS } from '#/db/schema/property.ts';
import { fail } from '#/lib/errors.ts';
import { Id, Money, Short } from '#/lib/validation.ts';
import { loadFolio, loadPayment } from '#/modules/folios/models/model.ts';
import {
  adjustmentLine,
  loadItem,
  postAdjustment,
  voidCharge,
} from '#/modules/folios/procedures/charges.ts';
import { gatewayRefundOf } from '#/modules/folios/procedures/invoicePayments.ts';
import { refundShare } from '#/modules/folios/services/refundShare.ts';
import { refundAtDesk } from '#/modules/folios/procedures/payments.ts';
import { latestClose, reopenDay } from '#/modules/days/services/audit.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { loadCheck } from '#/modules/restaurant/models/model.ts';
import { voidOpenCheck } from '#/modules/restaurant/procedures/checks.ts';
import { discountCheck, checkReduction } from '#/modules/restaurant/procedures/settle.ts';
import { listedReservation } from '#/modules/reservations/models/model.ts';
import { approvedDiscount, ApprovedStay } from '#/modules/reservations/procedures/modify.ts';

/**
 * What an approval does once approved: the same call the member was refused, less its reason,
 * which the request keeps. A gateway refund goes through core, so approving it runs outside the
 * database transaction.
 */
export const ApprovalAction = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('payment.refund'),
    paymentId: Id,
    amount: Money.min(1),
    method: z.enum(PAYMENT_METHODS).exclude(['invoice']).optional(),
  }),
  z.object({
    type: z.literal('payment.gatewayRefund'),
    paymentId: Id,
    amount: Money.min(1).optional(),
    manual: z.boolean().default(false),
  }),
  z.object({ type: z.literal('charge.void'), itemId: Id }),
  z.object({
    type: z.literal('folio.adjust'),
    folioId: Id,
    kind: z.enum(['adjustment', 'discount']).default('discount'),
    description: Short.min(1),
    amount: z.int().min(-1_000_000_000_00).max(-1),
  }),
  z.object({ type: z.literal('check.void'), checkId: Id }),
  z
    .object({
      type: z.literal('check.discount'),
      checkId: Id,
      kind: z.enum(DISCOUNT_KINDS),
      value: z.int().min(1).max(1_000_000_000_00),
    })
    .refine((input) => input.kind !== 'percent' || input.value <= 100, {
      path: ['value'],
      message: 'A percent is up to 100',
    }),
  z.object({
    type: z.literal('reservation.discount'),
    reservationId: Id,
    discount: Money,
    stay: ApprovedStay.optional(),
  }),
  z.object({ type: z.literal('day.reopen'), closeId: Id }),
]);

export type ApprovalAction = z.infer<typeof ApprovalAction>;

type Described = {
  kind: (typeof APPROVAL_KINDS)[number];
  /** The record it changes and what kind it is. */
  recordId: string;
  propertyId: string;
  label: string;
  amount: number;
  currency: string;
};

const describeFolioAction = async (tx: Tx, action: ApprovalAction): Promise<Described | null> => {
  switch (action.type) {
    case 'payment.refund':
    case 'payment.gatewayRefund': {
      const payment = await loadPayment(tx, action.paymentId);

      if (action.type === 'payment.gatewayRefund' && !payment.invoiceId)
        throw fail('NOT_AN_INVOICE', 'This payment was recorded by hand');

      if (action.type === 'payment.gatewayRefund' && payment.status !== 'paid')
        throw fail('WRONG_STATUS', 'Only a paid payment can be refunded', {
          status: payment.status,
        });
      const folio = await loadFolio(tx, payment.folioId);

      return {
        kind: 'refund',
        recordId: payment.id,
        propertyId: folio.propertyId,
        label: folio.number,
        amount:
          action.type === 'payment.refund'
            ? refundShare(folio, payment, action).amount
            : gatewayRefundOf(payment, action.amount),
        currency: folio.currency,
      };
    }

    case 'charge.void': {
      const item = await loadItem(tx, action.itemId);
      const folio = await loadFolio(tx, item.folioId);

      return {
        kind: 'void',
        recordId: item.id,
        propertyId: folio.propertyId,
        label: `${folio.number} · ${item.description}`,
        amount: item.amount,
        currency: folio.currency,
      };
    }

    case 'folio.adjust': {
      const folio = await loadFolio(tx, action.folioId);
      const rules = await rulesFor(tx, await loadProperty(tx, folio.propertyId));

      return {
        kind: 'discount',
        recordId: folio.id,
        propertyId: folio.propertyId,
        label: `${folio.number} · ${action.description}`,
        amount: -adjustmentLine(rules, action).amount,
        currency: folio.currency,
      };
    }

    default:
      return null;
  }
};

const describeOtherAction = async (tx: Tx, action: ApprovalAction): Promise<Described> => {
  switch (action.type) {
    case 'check.void':
    case 'check.discount': {
      const check = await loadCheck(tx, action.checkId);
      const isVoid = action.type === 'check.void';

      return {
        kind: isVoid ? 'void' : 'discount',
        recordId: check.id,
        propertyId: check.propertyId,
        label: `${check.outletName} · ${check.number}`,
        amount: await checkReduction(tx, check, isVoid ? undefined : action),
        currency: check.currency,
      };
    }

    case 'reservation.discount': {
      const reservation = await listedReservation(tx, action.reservationId);

      return {
        kind: 'rate_override',
        recordId: reservation.id,
        propertyId: reservation.propertyId,
        label: reservation.number,
        amount: action.discount,
        currency: reservation.currency,
      };
    }

    default:
      throw fail('NOTHING_TO_APPROVE', 'This change takes nothing off');
  }
};

/** A reopen takes nothing off: it names the closed day, the property's latest. */
const describeReopen = async (tx: Tx, closeId: string): Promise<Described> => {
  const close = await latestClose(tx, closeId);
  const property = await loadProperty(tx, close.propertyId);

  return {
    kind: 'day_reopen',
    recordId: close.id,
    propertyId: close.propertyId,
    label: close.day,
    amount: 0,
    currency: property.currency,
  };
};

/**
 * The record an authorized action changes and what it takes off. A reopen takes nothing off;
 * any other action that takes nothing off is refused with `NOTHING_TO_APPROVE`.
 */
export const describe = async (tx: Tx, action: ApprovalAction) => {
  if (action.type === 'day.reopen') return describeReopen(tx, action.closeId);

  const described =
    (await describeFolioAction(tx, action)) ?? (await describeOtherAction(tx, action));

  if (described.amount <= 0) throw fail('NOTHING_TO_APPROVE', 'This change takes nothing off');

  return described;
};

type Approved = { action: ApprovalAction; reason: string; requestedBy: string };

/**
 * Does an approved action in the approver's transaction, past the limit or the permission it
 * needed. A gateway refund is not
 * one of these: it goes through core, outside the transaction.
 */
export const perform = async (
  tx: Tx,
  member: PluginMember,
  { action, reason, requestedBy }: Approved,
) => {
  switch (action.type) {
    case 'payment.refund':
      return void (await refundAtDesk(tx, member, { ...action, reason }, true));
    case 'charge.void':
      return void (await voidCharge(tx, member, { itemId: action.itemId, reason }, true));
    case 'folio.adjust':
      return void (await postAdjustment(tx, member, action, true));
    case 'check.void':
      return void (await voidOpenCheck(tx, member, { id: action.checkId, reason }, true));
    case 'check.discount':
      return void (await discountCheck(
        tx,
        { ...action, id: action.checkId, reason },
        requestedBy,
        true,
      ));
    case 'reservation.discount':
      return void (await approvedDiscount(tx, member, {
        id: action.reservationId,
        discount: action.discount,
        stay: action.stay,
      }));
    case 'day.reopen':
      return void (await reopenDay(tx, member, { closeId: action.closeId, reason, requestedBy }));
    case 'payment.gatewayRefund':
      return undefined;
  }
};
