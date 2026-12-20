import { and, desc, eq, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { checkLines, checks, LINE_STATUSES } from '#/db/schema/checks.ts';
import { guestOrders } from '#/db/schema/guestOrders.ts';
import { rooms } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { outletItems } from '#/db/schema/restaurant.ts';

const CookLine = z.object({
  id: z.string(),
  name: z.string(),
  quantity: z.int(),
  note: z.string(),
  status: z.enum(LINE_STATUSES),
  readyAt: z.date().nullable(),
  servedAt: z.date().nullable(),
  prepMinutes: z.int().nullable(),
});

/** One send of a check: what the kitchen got at once, for one table or one room. */
export const Ticket = z.object({
  checkId: z.string(),
  number: z.string(),
  tableName: z.string(),
  /** The room a room service check goes to; null for one at a table or the counter. */
  roomNumber: z.string().nullable(),
  covers: z.int().nullable(),
  waiter: z.string(),
  /** What the guest wrote for the whole order from the table's QR code, allergies and such. */
  orderNote: z.string(),
  sentAt: z.date(),
  lines: z.array(CookLine),
});

type Ticket = z.infer<typeof Ticket>;

/**
 * The outlet's kitchen lines `where` picks, newest sent first, at most `limit`, grouped a ticket
 * per send in the order they came.
 */
export const ticketsAt = async (
  tx: Tx,
  outletId: string,
  { where, limit }: { where: SQL | undefined; limit: number },
) => {
  const rows = await tx
    .select({
      id: checkLines.id,
      name: checkLines.name,
      quantity: checkLines.quantity,
      note: checkLines.note,
      status: checkLines.status,
      sentAt: checkLines.sentAt,
      readyAt: checkLines.readyAt,
      servedAt: checkLines.servedAt,
      sentBy: checkLines.sentBy,
      prepMinutes: outletItems.prepMinutes,
      checkId: checks.id,
      number: checks.number,
      tableName: checks.tableName,
      roomNumber: rooms.number,
      covers: checks.covers,
      orderNote: guestOrders.note,
    })
    .from(checkLines)
    .innerJoin(checks, eq(checks.id, checkLines.checkId))
    .innerJoin(outletItems, eq(outletItems.id, checkLines.itemId))
    .leftJoin(guestOrders, eq(guestOrders.checkId, checks.id))
    .leftJoin(reservations, eq(reservations.id, checks.roomReservationId))
    .leftJoin(rooms, eq(rooms.id, reservations.roomId))
    .where(and(eq(checks.outletId, outletId), where))
    .orderBy(desc(checkLines.sentAt), desc(checkLines.createdAt), desc(checkLines.id))
    .limit(limit);

  const byTicket = new Map<string, Ticket>();

  for (const {
    checkId,
    number,
    tableName,
    roomNumber,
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
      roomNumber,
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
};
