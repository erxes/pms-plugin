import { and, eq, gt, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { LINE_STATUSES } from '#/db/schema/checks.ts';
import { checkLines, checks } from '#/db/schema/checks.ts';
import { reads, writes } from '#/orpc.ts';
import { Id } from '#/lib/validation.ts';
import { inOutlet, ofRecord, Within } from '#/modules/access/scope.ts';
import { fail, found } from '#/lib/errors.ts';
import { ticketsAt, Ticket } from '../queries/tickets.ts';
import { roomOrderProcedures } from './roomOrders.ts';

/** The most lines the screen shows: the newest, so old ones never push new orders off. */
const SCREEN_LINES = 500;

/** How long what the kitchen handed over can be called back to the pass. */
const RECALL_MS = 60 * 60_000;

/** The most handed-over lines the recall list shows, the newest. */
const RECALL_LINES = 100;

/**
 * What the outlet's kitchen has to cook or hand over, oldest first, a ticket per send. A line
 * stays until the kitchen hands it over, even once its check is paid: a guest's QR order is paid
 * before it is cooked. A voided check's lines are not cooked.
 */
const tickets = reads(PERMISSIONS.kitchenWork)
  .use(ofRecord('outlet', 'outletId'))
  .use(inOutlet('outlet', 'outletId'))
  .route({ summary: "List the kitchen's tickets, oldest first, with their lines" })
  .input(Within.extend({ outletId: Id }))
  .output(z.array(Ticket))
  .handler(({ input, context: { tx } }) =>
    ticketsAt(tx, input.outletId, {
      where: and(ne(checks.status, 'voided'), inArray(checkLines.status, ['sent', 'ready'])),
      limit: SCREEN_LINES,
    }),
  );

/**
 * What the kitchen handed over in the last hour, newest first, so a line bumped by mistake can
 * go back to the pass. A voided check's lines are gone.
 */
const served = reads(PERMISSIONS.kitchenWork)
  .use(ofRecord('outlet', 'outletId'))
  .use(inOutlet('outlet', 'outletId'))
  .route({ summary: 'List what the kitchen handed over in the last hour, newest first' })
  .input(Within.extend({ outletId: Id }))
  .output(z.array(Ticket))
  .handler(async ({ input, context: { tx } }) =>
    (
      await ticketsAt(tx, input.outletId, {
        where: and(
          ne(checks.status, 'voided'),
          eq(checkLines.status, 'served'),
          gt(checkLines.servedAt, new Date(Date.now() - RECALL_MS)),
        ),
        limit: RECALL_LINES,
      })
    ).toReversed(),
  );

const NEXT: Record<(typeof LINE_STATUSES)[number], readonly string[]> = {
  new: [],
  sent: ['ready', 'served'],
  ready: ['served', 'sent'],
  served: ['ready'],
};

/**
 * Moves the outlet's lines on in the kitchen: cooked is `ready`, handed to the waiter is
 * `served`. A line marked ready by mistake goes back to `sent`, one handed over by mistake back
 * to `ready`. A line still cooking can go straight to `served`, which clears a ticket left on the
 * screen without timing it as cooked. A line already at the status stays as it was, so a second
 * press keeps when it was ready. What was served without the kitchen never comes back to it.
 */
const mark = writes(PERMISSIONS.kitchenWork)
  .use(ofRecord('outlet', 'outletId'))
  .use(inOutlet('outlet', 'outletId'))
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
      .select({
        id: checkLines.id,
        name: checkLines.name,
        status: checkLines.status,
        servedAt: checkLines.servedAt,
      })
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
      (line) =>
        line.status !== input.status &&
        (!NEXT[line.status].includes(input.status) || (line.status === 'served' && !line.servedAt)),
    );

    if (lines.length !== new Set(input.lineIds).size) found(undefined, 'check_line');

    if (stuck) {
      throw fail('WRONG_STATUS', `${stuck.name} is ${stuck.status}`, { status: stuck.status });
    }

    await tx
      .update(checkLines)
      .set(
        input.status === 'served'
          ? { status: input.status, servedAt: new Date() }
          : {
              status: input.status,
              readyAt: input.status === 'ready' ? new Date() : null,
              servedAt: null,
            },
      )
      .where(
        inArray(
          checkLines.id,
          lines.filter((line) => line.status !== input.status).map((line) => line.id),
        ),
      );

    return { ids: lines.map((line) => line.id) };
  });

export const kitchenProcedures = { tickets, served, mark, ...roomOrderProcedures };
