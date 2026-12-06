import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { outletItems } from '#/db/schema/restaurant.ts';
import { checkLines, checks } from '#/db/schema/checks.ts';
import { writes } from '#/orpc.ts';
import { loadPricing } from '#/modules/pricing/evaluate.ts';
import { refreshCheckPrices } from '../services/checkPrices.ts';
import { nextNumber } from '#/modules/settings/procedures/settings.ts';
import { Id, Short } from '#/lib/validation.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { fail, found } from '#/lib/errors.ts';
import {
  Check,
  CheckLine,
  lineColumns,
  linesOf,
  loadCheck,
  lockOpenCheck,
  selectItems,
} from '../models/model.ts';

const refreshedLine = async (
  tx: Tx,
  check: Awaited<ReturnType<typeof lockOpenCheck>>,
  id: string,
) =>
  found(
    (await refreshCheckPrices(tx, check)).find((line) => line.id === id),
    'check_line',
  );

const Quantity = z.int().min(1).max(999);

/**
 * Adds a dish or drink at the menu's price now. The same line again, not sent yet and with no
 * note, adds to its quantity, so a tap per plate counts the plates.
 */
const addLine = writes(PERMISSIONS.checkWork)
  .use(ofRecord('check', 'checkId'))
  .route({ summary: 'Add a dish from the menu to an open check' })
  .input(
    Within.extend({
      checkId: Id,
      itemId: Id,
      quantity: Quantity.default(1),
      note: Short.default(''),
    }),
  )
  .output(CheckLine)
  .handler(async ({ input, context: { tx, member } }) => {
    const check = await lockOpenCheck(tx, input.checkId);

    const [line] = await selectItems(tx).where(
      and(
        eq(outletItems.id, input.itemId),
        eq(outletItems.outletId, check.outletId),
        eq(outletItems.active, true),
      ),
    );

    const item = found(line, 'outlet_item');

    if (!input.note) {
      const [same] = await tx
        .update(checkLines)
        .set({ quantity: sql`least(${checkLines.quantity} + ${input.quantity}, 999)` })
        .where(
          and(
            eq(checkLines.checkId, check.id),
            eq(checkLines.itemId, item.id),
            sql`coalesce(${checkLines.baseUnitPrice}, ${checkLines.unitPrice}) = ${item.price}`,
            eq(checkLines.note, ''),
            eq(checkLines.status, 'new'),
          ),
        )
        .returning(lineColumns);

      if (same) return refreshedLine(tx, check, same.id);
    }

    const [saved] = await tx
      .insert(checkLines)
      .values({
        orgId: member.orgId,
        checkId: check.id,
        itemId: item.id,
        productId: item.productId,
        name: item.name,
        quantity: input.quantity,
        baseUnitPrice: item.price,
        unitPrice: item.price,
        note: input.note,
      })
      .returning(lineColumns);

    const id = found(saved, 'check_line').id;

    return refreshedLine(tx, check, id);
  });

const lineOn = async (tx: Tx, id: string, checkId?: string) =>
  found(
    (
      await tx
        .select(lineColumns)
        .from(checkLines)
        .where(and(eq(checkLines.id, id), checkId ? eq(checkLines.checkId, checkId) : undefined))
    )[0],
    'check_line',
  );

/**
 * A line with its open check, locked. The line is read again under the check's lock: a send that
 * ran meanwhile sent it, and a split moved it off, so what it is now decides what may change.
 */
const lockLine = async (tx: Tx, id: string) => {
  const check = await lockOpenCheck(tx, (await lineOn(tx, id)).checkId);

  return { line: await lineOn(tx, id, check.id), check };
};

/** A line changes until it goes to the kitchen: the kitchen cooks what it was sent. */
const updateLine = writes(PERMISSIONS.checkWork)
  .use(ofRecord('checkLine'))
  .route({ summary: "Change a line's quantity or note before it goes to the kitchen" })
  .input(Within.extend({ id: Id, quantity: Quantity.optional(), note: Short.optional() }))
  .output(CheckLine)
  .handler(async ({ input: { id, propertyId: _property, ...fields }, context: { tx } }) => {
    const { line, check } = await lockLine(tx, id);

    if (line.status !== 'new') {
      throw fail(
        'WRONG_STATUS',
        `${line.name} went to the kitchen: remove it with a reason instead`,
        { status: line.status },
      );
    }

    await tx.update(checkLines).set(fields).where(eq(checkLines.id, id));

    return refreshedLine(tx, check, id);
  });

/**
 * A line comes off only while its check is open: nothing has been charged for it yet. One the
 * kitchen has comes off with a reason, kept on record.
 */
const removeLine = writes(PERMISSIONS.checkWork)
  .use(ofRecord('checkLine'))
  .route({ summary: 'Take a line off a check, with a reason once it was sent' })
  .input(Within.extend({ id: Id, reason: Short.default('') }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const { line, check } = await lockLine(tx, input.id);

    if (line.status !== 'new') {
      if (!input.reason) {
        throw fail('REASON_REQUIRED', `${line.name} went to the kitchen: say why it comes off`);
      }

      await recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'pms.check.line_removed',
        targetType: 'check',
        targetId: check.id,
        targetLabel: check.number,
        changes: {
          name: line.name,
          quantity: line.quantity,
          status: line.status,
          reason: input.reason,
        },
      });
    }

    await tx.delete(checkLines).where(eq(checkLines.id, input.id));
    await refreshCheckPrices(tx, check);

    return { id: input.id };
  });

/** Sends what is new on the check to the kitchen, for its ticket. */
const send = writes(PERMISSIONS.checkWork)
  .use(ofRecord('check'))
  .route({ summary: "Send a check's new lines to the kitchen" })
  .input(Within.extend({ id: Id }))
  .output(z.object({ check: Check, sent: z.array(CheckLine) }))
  .handler(async ({ input, context: { tx, member } }) => {
    const check = await lockOpenCheck(tx, input.id);

    const sent = await tx
      .update(checkLines)
      .set({ status: 'sent', sentAt: new Date(), sentBy: member.userId })
      .where(and(eq(checkLines.checkId, check.id), eq(checkLines.status, 'new')))
      .returning(lineColumns);

    if (!sent.length) throw fail('NOTHING_TO_SEND', `Check ${check.number} has nothing new`);

    return { check: await loadCheck(tx, check.id), sent };
  });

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
const split = writes(PERMISSIONS.checkWork)
  .use(ofRecord('check'))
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
  .handler(async ({ input, context: { tx, member } }) => {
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

    const percent = check.discountKind === 'percent';

    const [saved] = await tx
      .insert(checks)
      .values({
        orgId: member.orgId,
        number: await nextNumber(tx, member.orgId, 'check', check.propertyId),
        propertyId: check.propertyId,
        outletId: check.outletId,
        tableId: check.tableId,
        tableName: check.tableName,
        // Its dishes were ordered on the original check, including for order-time promotions.
        createdAt: check.createdAt,
        discountKind: percent ? 'percent' : null,
        discountValue: percent ? check.discountValue : 0,
        discountReason: percent ? check.discountReason : '',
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

    return loadCheck(tx, splitId);
  });

export const lineProcedures = { addLine, updateLine, removeLine, send, split };
