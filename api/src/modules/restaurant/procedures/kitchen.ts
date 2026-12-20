import { and, desc, eq, gt, inArray, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { outletItems } from '#/db/schema/restaurant.ts';
import { checkLines, checks, LINE_STATUSES } from '#/db/schema/checks.ts';
import { guestOrders } from '#/db/schema/guestOrders.ts';
import { reads, writes } from '#/orpc.ts';
import { Id } from '#/lib/validation.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { fail, found } from '#/lib/errors.ts';
import { roomOrderProcedures } from './roomOrders.ts';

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
  /** What the guest wrote for the whole order from the table's QR code, allergies and such. */
  orderNote: z.string(),
  sentAt: z.date(),
  lines: z.array(CookLine),
});

/**
 * How long a closed check's lines stay on the kitchen screen. A guest's QR order closes as soon
 * as it is paid, before it is cooked; past this, what nobody marked served is not waited for.
 */
const CLOSED_KEEP_MS = 4 * 60 * 60_000;

/** The most lines the screen shows: the newest, so old ones never push new orders off. */
const SCREEN_LINES = 500;

/**
 * What the outlet's kitchen has to cook or hand over, oldest first, a ticket per send: the lines
 * of its open checks, and of checks closed in the last four hours. A voided check's lines are not
 * cooked.
 */
const tickets = reads(PERMISSIONS.kitchenWork)
  .use(ofRecord('outlet', 'outletId'))
  .route({ summary: "List the kitchen's tickets, oldest first, with their lines" })
  .input(Within.extend({ outletId: Id }))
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
        orderNote: guestOrders.note,
      })
      .from(checkLines)
      .innerJoin(checks, eq(checks.id, checkLines.checkId))
      .innerJoin(outletItems, eq(outletItems.id, checkLines.itemId))
      .leftJoin(guestOrders, eq(guestOrders.checkId, checks.id))
      .where(
        and(
          eq(checks.outletId, input.outletId),
          or(
            eq(checks.status, 'open'),
            and(
              eq(checks.status, 'closed'),
              gt(checks.closedAt, new Date(Date.now() - CLOSED_KEEP_MS)),
            ),
          ),
          inArray(checkLines.status, ['sent', 'ready']),
        ),
      )
      .orderBy(desc(checkLines.sentAt), desc(checkLines.createdAt), desc(checkLines.id))
      .limit(SCREEN_LINES);

    const byTicket = new Map<string, z.infer<typeof Ticket>>();

    for (const {
      checkId,
      number,
      tableName,
      covers,
      sentAt,
      sentBy,
      orderNote,
      ...line
    } of rows.toReversed()) {
      const at = sentAt ?? new Date(0);
      const key = `${checkId}:${at.toISOString()}`;

      const ticket = byTicket.get(key) ?? {
        checkId,
        number,
        tableName,
        covers,
        waiter: sentBy ?? '',
        orderNote: orderNote ?? '',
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
  sent: ['ready', 'served'],
  ready: ['served', 'sent'],
  served: [],
};

/**
 * Moves the outlet's lines on in the kitchen: cooked is `ready`, handed to the waiter is
 * `served`. A line marked ready by mistake goes back to `sent`. A line still cooking can go
 * straight to `served`, which clears a ticket left on the screen without timing it as cooked.
 * A line already at the status stays as it was, so a second press keeps when it was ready.
 */
const mark = writes(PERMISSIONS.kitchenWork)
  .use(ofRecord('outlet', 'outletId'))
  .route({ summary: 'Mark kitchen lines sent, ready or served' })
  .input(
    Within.extend({
      outletId: Id,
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
      .where(
        and(
          inArray(checkLines.id, input.lineIds),
          eq(checks.outletId, input.outletId),
          ne(checks.status, 'voided'),
        ),
      )
      .for('update', { of: checkLines });

    const stuck = lines.find(
      (line) => line.status !== input.status && !NEXT[line.status].includes(input.status),
    );

    if (lines.length !== new Set(input.lineIds).size) found(undefined, 'check_line');

    if (stuck) {
      throw fail('WRONG_STATUS', `${stuck.name} is ${stuck.status}`, { status: stuck.status });
    }

    await tx
      .update(checkLines)
      .set({
        status: input.status,
        ...(input.status === 'served'
          ? {}
          : { readyAt: input.status === 'ready' ? new Date() : null }),
      })
      .where(
        inArray(
          checkLines.id,
          lines.filter((line) => line.status !== input.status).map((line) => line.id),
        ),
      );

    return { ids: lines.map((line) => line.id) };
  });

export const kitchenProcedures = { tickets, mark, ...roomOrderProcedures };
