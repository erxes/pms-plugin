import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { outletItems } from '#/db/schema/restaurant.ts';
import { checkLines, checks, LINE_STATUSES } from '#/db/schema/checks.ts';
import { reads, writes } from '#/orpc.ts';
import { Id } from '#/lib/validation.ts';
import { fail, found } from '#/lib/errors.ts';

const CookLine = z.object({
  id: z.string(),
  name: z.string(),
  quantity: z.int(),
  note: z.string(),
  status: z.enum(LINE_STATUSES),
  readyAt: z.date().nullable(),
  prepMinutes: z.int().nullable(),
});

/** One send of a check: what the kitchen got at once, for one table. */
const Ticket = z.object({
  checkId: z.string(),
  number: z.string(),
  tableName: z.string(),
  covers: z.int().nullable(),
  waiter: z.string(),
  sentAt: z.date(),
  lines: z.array(CookLine),
});

/**
 * What the outlet's kitchen has to cook or hand over, oldest first, a ticket per send. A voided
 * check's lines are not cooked.
 */
const tickets = reads(PERMISSIONS.kitchenWork)
  .route({ summary: "List the kitchen's tickets, oldest first, with their lines" })
  .input(z.object({ outletId: Id }))
  .output(z.array(Ticket))
  .handler(async ({ input, context: { tx } }) => {
    const rows = await tx
      .select({
        id: checkLines.id,
        name: checkLines.name,
        quantity: checkLines.quantity,
        note: checkLines.note,
        status: checkLines.status,
        sentAt: checkLines.sentAt,
        readyAt: checkLines.readyAt,
        sentBy: checkLines.sentBy,
        prepMinutes: outletItems.prepMinutes,
        checkId: checks.id,
        number: checks.number,
        tableName: checks.tableName,
        covers: checks.covers,
      })
      .from(checkLines)
      .innerJoin(checks, eq(checks.id, checkLines.checkId))
      .innerJoin(outletItems, eq(outletItems.id, checkLines.itemId))
      .where(
        and(
          eq(checks.outletId, input.outletId),
          ne(checks.status, 'voided'),
          inArray(checkLines.status, ['sent', 'ready']),
        ),
      )
      .orderBy(asc(checkLines.sentAt), asc(checkLines.createdAt), asc(checkLines.id))
      .limit(500);

    const byTicket = new Map<string, z.infer<typeof Ticket>>();

    for (const { checkId, number, tableName, covers, sentAt, sentBy, ...line } of rows) {
      const at = sentAt ?? new Date(0);
      const key = `${checkId}:${at.toISOString()}`;

      const ticket = byTicket.get(key) ?? {
        checkId,
        number,
        tableName,
        covers,
        waiter: sentBy ?? '',
        sentAt: at,
        lines: [],
      };

      ticket.lines.push(line);
      byTicket.set(key, ticket);
    }

    return [...byTicket.values()];
  });

const NEXT: Record<(typeof LINE_STATUSES)[number], readonly string[]> = {
  new: [],
  sent: ['ready'],
  ready: ['served', 'sent'],
  served: [],
};

/**
 * Moves lines on in the kitchen: cooked is `ready`, handed to the waiter is `served`. A line
 * marked ready by mistake goes back to `sent`.
 */
const mark = writes(PERMISSIONS.kitchenWork)
  .route({ summary: 'Mark kitchen lines sent, ready or served' })
  .input(
    z.object({
      lineIds: z.array(Id).min(1).max(200),
      status: z.enum(['sent', 'ready', 'served']),
    }),
  )
  .output(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ input, context: { tx } }) => {
    const lines = await tx
      .select({ id: checkLines.id, name: checkLines.name, status: checkLines.status })
      .from(checkLines)
      .innerJoin(checks, eq(checks.id, checkLines.checkId))
      .where(and(inArray(checkLines.id, input.lineIds), ne(checks.status, 'voided')))
      .for('update', { of: checkLines });

    const stuck = lines.find(
      (line) => line.status !== input.status && !NEXT[line.status].includes(input.status),
    );

    if (lines.length !== new Set(input.lineIds).size) found(undefined, 'check_line');

    if (stuck) {
      throw fail('WRONG_STATUS', `${stuck.name} is ${stuck.status}`, { status: stuck.status });
    }

    const saved = await tx
      .update(checkLines)
      .set({
        status: input.status,
        ...(input.status === 'ready' ? { readyAt: new Date() } : {}),
        ...(input.status === 'sent' ? { readyAt: null } : {}),
      })
      .where(inArray(checkLines.id, input.lineIds))
      .returning({ id: checkLines.id });

    return { ids: saved.map((line) => line.id) };
  });

export const kitchenProcedures = { tickets, mark };
