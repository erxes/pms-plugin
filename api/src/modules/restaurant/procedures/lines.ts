import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { outletItems } from '#/db/schema/restaurant.ts';
import { checkLineRemovals, checkLines } from '#/db/schema/checks.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import { withOrg } from '#/db/client.ts';
import { callsCore, writes } from '#/orpc.ts';
import { touchDoc } from '#/modules/stock/documents.ts';
import { placeAt } from '#/modules/stock/places.ts';
import { takeFirst } from '#/modules/stock/take.ts';
import { anyGoods, checkDoc, lineSellsGoods } from '../services/stock.ts';
import { split } from './split.ts';
import { refreshCheckPrices } from '../services/checkPrices.ts';
import { Id, Short } from '#/lib/validation.ts';
import { inOutlet, ofRecord, Within } from '#/modules/access/scope.ts';
import { fail, found } from '#/lib/errors.ts';
import {
  Check,
  CheckLine,
  LineQuantity as Quantity,
  lineColumns,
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

/**
 * Adds a dish or drink at the menu's price now. The same line again, not sent yet and with no
 * note, adds to its quantity, so a tap per plate counts the plates.
 */
const addLine = callsCore(PERMISSIONS.checkWork)
  .use(ofRecord('check', 'checkId'))
  .use(inOutlet('check', 'checkId'))
  .route({
    summary:
      'Add a dish from the menu to an open check; goods leave the outlet’s stock in erxes, NO_STOCK when it has too few',
  })
  .input(
    Within.extend({
      checkId: Id,
      itemId: Id,
      quantity: Quantity.default(1),
      note: Short.default(''),
    }),
  )
  .output(CheckLine)
  .handler(({ input, context: { member } }) =>
    takeFirst(member.orgId, checkDoc(input.checkId), {
      at: 'counter',
      goods: (tx) => anyGoods(tx, [input.itemId]),
      change: (tx) => addTo(tx, member, input),
    }),
  );

const addTo = async (
  tx: Tx,
  member: PluginMember,
  input: { checkId: string; itemId: string; quantity: number; note: string },
) => {
  const check = await lockOpenCheck(tx, input.checkId);

  const [line] = await selectItems(tx).where(
    and(
      eq(outletItems.id, input.itemId),
      eq(outletItems.outletId, check.outletId),
      eq(outletItems.active, true),
    ),
  );

  const item = found(line, 'outlet_item');
  const place = await placeAt(tx, check.outletId, { goods: item.goods });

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
          // A line from before its outlet moved keeps its place: more goes on a new line.
          sql`${checkLines.branchId} is not distinct from ${place.branchId}`,
          sql`${checkLines.departmentId} is not distinct from ${place.departmentId}`,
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
      ...place,
    })
    .returning(lineColumns);

  const id = found(saved, 'check_line').id;

  return refreshedLine(tx, check, id);
};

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
const updateLine = callsCore(PERMISSIONS.checkWork)
  .use(ofRecord('checkLine'))
  .use(inOutlet('checkLine'))
  .route({
    summary:
      "Change a line's quantity or note before it goes to the kitchen; more goods than the outlet has is NO_STOCK",
  })
  .input(Within.extend({ id: Id, quantity: Quantity.optional(), note: Short.optional() }))
  .output(CheckLine)
  .handler(async ({ input: { id, propertyId: _property, ...fields }, context: { member } }) => {
    const { checkId } = await withOrg(member.orgId, (tx) => lineOn(tx, id));

    return takeFirst(member.orgId, checkDoc(checkId), {
      at: 'counter',
      goods: (tx) => lineSellsGoods(tx, id),
      change: (tx) => changeLine(tx, id, fields),
    });
  });

const changeLine = async (tx: Tx, id: string, fields: { quantity?: number; note?: string }) => {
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
};

/**
 * A line comes off only while its check is open: nothing has been charged for it yet. One the
 * kitchen has comes off with a reason, kept on record.
 */
const removeLine = writes(PERMISSIONS.checkWork)
  .use(ofRecord('checkLine'))
  .use(inOutlet('checkLine'))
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

    await tx.insert(checkLineRemovals).values({
      orgId: member.orgId,
      propertyId: check.propertyId,
      checkId: check.id,
      productId: line.productId,
      name: line.name,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      sentAt: line.sentAt,
      removedBy: member.userId,
      reason: input.reason,
    });
    await tx.delete(checkLines).where(eq(checkLines.id, input.id));
    await refreshCheckPrices(tx, check);
    await touchDoc(tx, checkDoc(check.id));

    return { id: input.id };
  });

/** Sends what is new on the check to the kitchen, for its ticket. */
const send = writes(PERMISSIONS.checkWork)
  .use(ofRecord('check'))
  .use(inOutlet('check'))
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

export const lineProcedures = { addLine, updateLine, removeLine, send, split };
