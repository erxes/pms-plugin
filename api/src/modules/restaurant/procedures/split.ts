import type { PluginMember } from '@erxes/plugin-sdk';
import { inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { checkLines, checks } from '#/db/schema/checks.ts';
import { callsCore } from '#/orpc.ts';
import { touchDoc } from '#/modules/stock/documents.ts';
import { placeUnsentNow } from '#/modules/stock/unplaced.ts';
import { loadPricing } from '#/modules/pricing/evaluate.ts';
import { nextNumber } from '#/modules/settings/procedures/settings.ts';
import { Id } from '#/lib/validation.ts';
import { inOutlet, ofRecord, Within } from '#/modules/access/scope.ts';
import { fail, found } from '#/lib/errors.ts';
import {
  Check,
  LineQuantity as Quantity,
  linesOf,
  loadCheck,
  lockOpenCheck,
} from '../models/model.ts';
import { refreshCheckPrices } from '../services/checkPrices.ts';
import { checkDoc } from '../services/stock.ts';

const priceSplit = async (
  tx: Tx,
  check: Awaited<ReturnType<typeof lockOpenCheck>>,
  splitId: string,
) => {
  const pricing = await loadPricing(tx, check.propertyId, 'restaurant');
  const now = new Date();
  const remaining = await refreshCheckPrices(tx, check, pricing, now);

  // An amount off stays on the original check, even when splitting changes its price tier.
  if (
    check.discountKind === 'amount' &&
    check.discountValue >
      remaining.reduce((total, line) => total + line.unitPrice * line.quantity, 0)
  ) {
    throw fail(
      'DISCOUNT_TOO_BIG',
      `The discount on check ${check.number} is more than what stays on it: change it first`,
    );
  }

  await refreshCheckPrices(tx, { ...check, id: splitId }, pricing, now);
};

/**
 * Moves lines, or part of a line, to a new check at the same table, so each party pays its own.
 * A part keeps where it is in the kitchen. A percent off the check goes with it; an amount off
 * stays.
 */
export const split = callsCore(PERMISSIONS.checkWork)
  .use(ofRecord('check'))
  .use(inOutlet('check'))
  .route({ summary: 'Move lines, or part of one, to a new check at the same table' })
  .input(
    Within.extend({
      id: Id,
      lines: z
        .array(z.object({ id: Id, quantity: Quantity }))
        .min(1)
        .max(200)
        .refine((lines) => new Set(lines.map((line) => line.id)).size === lines.length, {
          message: 'Name each line once',
        }),
    }),
  )
  .output(Check)
  .handler(async ({ input, context: { member } }) => {
    // Asked before the lines move: core knows only the original check's goods.
    const placed = await placeUnsentNow(member.orgId, checkDoc(input.id));

    return withOrg(member.orgId, (tx) => splitCheck(tx, member, input, placed));
  });

type Discounted = Pick<
  typeof checks.$inferSelect,
  'discountKind' | 'discountValue' | 'discountReason' | 'discountedBy' | 'discountedAt'
>;

/** A percent off follows the lines onto the split check; an amount off stays where it was given. */
const splitDiscount = (check: Discounted) =>
  check.discountKind === 'percent'
    ? {
        discountKind: check.discountKind,
        discountValue: check.discountValue,
        discountReason: check.discountReason,
        discountedBy: check.discountedBy,
        discountedAt: check.discountedAt,
      }
    : {
        discountKind: null,
        discountValue: 0,
        discountReason: '',
        discountedBy: null,
        discountedAt: null,
      };

const splitCheck = async (
  tx: Tx,
  member: PluginMember,
  input: { id: string; lines: { id: string; quantity: number }[] },
  placed: boolean,
) => {
  const check = await lockOpenCheck(tx, input.id);
  const lines = await linesOf(tx, check.id);

  const moves = input.lines.map((moved) => {
    const line = found(
      lines.find((one) => one.id === moved.id),
      'check_line',
    );

    if (moved.quantity > line.quantity) {
      throw fail('QUANTITY_TOO_BIG', `${line.name} has ${line.quantity} on the check`, {
        max: line.quantity,
      });
    }

    return { line, quantity: moved.quantity };
  });

  const [saved] = await tx
    .insert(checks)
    .values({
      orgId: member.orgId,
      number: await nextNumber(tx, check.propertyId, 'check'),
      propertyId: check.propertyId,
      outletId: check.outletId,
      tableId: check.tableId,
      tableName: check.tableName,
      // Its dishes were ordered on the original check, including for order-time promotions.
      createdAt: check.createdAt,
      ...splitDiscount(check),
      createdBy: member.userId,
    })
    .returning({ id: checks.id });

  const { id: splitId } = found(saved, 'check');
  const whole = moves.filter(({ line, quantity }) => quantity === line.quantity);
  const parts = moves.filter(({ line, quantity }) => quantity < line.quantity);

  if (whole.length) {
    await tx
      .update(checkLines)
      .set({ checkId: splitId })
      .where(
        inArray(
          checkLines.id,
          whole.map(({ line }) => line.id),
        ),
      );
  }

  if (parts.length) {
    await tx
      .update(checkLines)
      .set({
        quantity: sql`${checkLines.quantity} - (case ${checkLines.id} ${sql.join(
          parts.map(({ line, quantity }) => sql`when ${line.id} then ${quantity}::int`),
          sql` `,
        )} end)`,
      })
      .where(
        inArray(
          checkLines.id,
          parts.map(({ line }) => line.id),
        ),
      );
    await tx.insert(checkLines).values(
      parts.map(({ line: { id: _id, createdAt: _at, updatedAt: _up, ...copy }, quantity }) => ({
        ...copy,
        orgId: member.orgId,
        checkId: splitId,
        quantity,
      })),
    );
  }

  await priceSplit(tx, check, splitId);
  await touchDoc(tx, checkDoc(check.id));
  await touchDoc(tx, { ...checkDoc(splitId), placed });

  return loadCheck(tx, splitId);
};
