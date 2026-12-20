import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, getTableColumns, isNull, ne, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { maintenanceOrders } from '#/db/schema/operations.ts';
import { BLOCK_KINDS, roomBlocks, rooms } from '#/db/schema/property.ts';
import { todayIn } from '#/lib/dates.ts';
import { inOrder } from '#/lib/sequence.ts';
import { reads, writes } from '#/orpc.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { cleanAfterBlock } from '#/modules/housekeeping/services/afterBlock.ts';
import { assertNotOversold, lockRoomType } from '#/modules/inventory/availability.ts';
import { reservationsInRoom } from '#/modules/inventory/queries/availability.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { Day, Id, Short } from '#/lib/validation.ts';
import {
  loadRoom,
  lockRoom,
  type RoomRow,
  type RoomState,
  roomWithState,
  reasonOf,
  statusSummary,
} from '../services/status.ts';
import { fail, found } from '#/lib/errors.ts';
import { type RoomCause, roomCause } from '#/manifest/summaries.ts';

const { orgId, ...columns } = getTableColumns(roomBlocks);

export const blockColumns = columns;

export const Block = createSelectSchema(roomBlocks).omit({ orgId: true });

export type BlockRow = Omit<typeof roomBlocks.$inferSelect, 'orgId'>;

const FOREVER = '9999-12-31';

/** Without `fromDate` the block starts today; without `toDate` it lasts until released. */
type BlockRequest = Pick<BlockRow, 'roomId' | 'kind' | 'reason'> &
  Partial<Pick<BlockRow, 'fromDate' | 'toDate' | 'maintenanceOrderId'>>;

const coversToday = (block: Pick<BlockRow, 'fromDate' | 'toDate'>, today: string) =>
  block.fromDate <= today && (block.toDate === null || block.toDate > today);

/** Whether another block on the room, still in force, covers that day. */
export const blockedBesides = async (tx: Tx, block: BlockRow, today: string) => {
  const [other] = await tx
    .select({ id: roomBlocks.id })
    .from(roomBlocks)
    .where(
      and(
        eq(roomBlocks.roomId, block.roomId),
        ne(roomBlocks.id, block.id),
        isNull(roomBlocks.releasedAt),
        sql`${roomBlocks.fromDate} <= ${today}`,
        sql`(${roomBlocks.toDate} is null or ${roomBlocks.toDate} > ${today})`,
      ),
    )
    .limit(1);

  return other !== undefined;
};

interface Actor {
  orgId: string;
  userId: string | null;
}

export const announce = async (
  tx: Tx,
  member: Actor,
  change: { room: RoomRow; from: RoomState; to: RoomState; cause: RoomCause; reason?: string },
) => {
  const { room, from, to } = change;

  if (from === to) return;

  await publishEvent(tx, {
    orgId: member.orgId,
    propertyId: room.propertyId,
    type: 'pms.room.status_changed',
    entityType: 'room',
    entityId: room.id,
    payload: {
      roomId: room.id,
      number: room.number,
      propertyId: room.propertyId,
      from,
      to,
      reason: reasonOf(change),
    },
    summary: statusSummary(room, change.cause),
    actorUserId: member.userId,
  });
};

const BLOCKED = { out_of_order: 'is out of order', out_of_service: 'is out of service' } as const;

/** What a block says the room became, with the reason it was given. */
export const blockedCause = ({ kind, reason }: Pick<BlockRow, 'kind' | 'reason'>) =>
  reason ? roomCause(`${BLOCKED[kind]}: {{reason}}`, { reason }) : roomCause(BLOCKED[kind], {});

export const blockRoom = async (tx: Tx, member: PluginMember, request: BlockRequest) => {
  const room = await loadRoom(tx, request.roomId);
  const property = await loadProperty(tx, room.propertyId);
  const today = todayIn(property.timezone);
  const fromDate = request.fromDate ?? today;
  const toDate = request.toDate ?? null;

  if (toDate !== null && toDate <= fromDate)
    throw fail('ENDS_BEFORE_START', 'The block must end after it starts');

  const roomType = await lockRoomType(tx, room.roomTypeId);
  // What the room is today before this block: another block may already hold it.
  const { state } = await roomWithState(tx, room.id, today);
  const starts = coversToday({ fromDate, toDate }, today);

  const [taken] = await reservationsInRoom(tx, {
    room,
    checkIn: fromDate,
    checkOut: toDate ?? FOREVER,
  });

  if (taken) {
    throw fail('ROOM_RESERVED', `Move ${taken.number} out of room ${room.number} first`, {
      roomId: room.id,
      room: room.number,
      reservationId: taken.id,
      number: taken.number,
    });
  }

  const [saved] = await tx
    .insert(roomBlocks)
    .values({
      orgId: member.orgId,
      roomId: room.id,
      kind: request.kind,
      fromDate,
      toDate,
      reason: request.reason,
      maintenanceOrderId: request.maintenanceOrderId,
      announcedAt: starts ? new Date() : null,
      createdBy: member.userId,
    })
    .returning(columns);

  const block = found(saved, 'block');

  await assertNotOversold(tx, {
    propertyId: room.propertyId,
    roomType,
    from: fromDate,
    to: toDate,
  });

  if (starts) {
    await announce(tx, member, {
      room,
      from: state,
      to: block.kind,
      cause: blockedCause(block),
      reason: block.reason,
    });
  }

  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'pms.room.blocked',
    targetType: 'room',
    targetId: room.id,
    targetLabel: room.number,
    changes: { kind: block.kind, fromDate, toDate, reason: block.reason },
  });

  return block;
};

/**
 * A block that has begun gives its room back dirty, with a cleaning task, to be cleaned before
 * it sells: also one whose dates ran out before anyone released it. While another block still
 * holds the room it stays as it is.
 */
export const releaseBlock = async (tx: Tx, member: Actor, block: BlockRow) => {
  if (block.releasedAt) return block;

  const room = await lockRoom(tx, block.roomId);
  const property = await loadProperty(tx, room.propertyId);
  const today = todayIn(property.timezone);
  const endsLater = block.toDate === null || block.toDate > today;

  const [saved] = await tx
    .update(roomBlocks)
    .set({
      releasedAt: new Date(),
      releasedBy: member.userId,
      toDate: endsLater ? (block.fromDate > today ? block.fromDate : today) : block.toDate,
    })
    .where(eq(roomBlocks.id, block.id))
    .returning(columns);

  if (block.fromDate <= today && !(await blockedBesides(tx, block, today))) {
    const status = room.status === 'occupied' ? room.status : 'vacant_dirty';

    await tx.update(rooms).set({ status }).where(eq(rooms.id, room.id));
    await announce(tx, member, {
      room,
      from: coversToday(block, today) ? block.kind : room.status,
      to: status,
      cause:
        status === 'occupied'
          ? roomCause('is back in service', {})
          : roomCause('is back in service: Clean it before selling', {}),
    });

    if (status === 'vacant_dirty') await cleanAfterBlock(tx, member, { room, block });
  }

  return found(saved, 'block');
};

/** A block released without its repair: the order no longer keeps the room, and says so. */
export const orderLetGo = async (tx: Tx, block: BlockRow) => {
  if (!block.maintenanceOrderId) return;

  await tx
    .update(maintenanceOrders)
    .set({ outOfOrder: false })
    .where(eq(maintenanceOrders.id, block.maintenanceOrderId));
};

export const releaseBlocksOf = async (tx: Tx, member: PluginMember, maintenanceOrderId: string) => {
  const open = await tx
    .select(columns)
    .from(roomBlocks)
    .where(
      and(eq(roomBlocks.maintenanceOrderId, maintenanceOrderId), isNull(roomBlocks.releasedAt)),
    );

  await inOrder(open, (block) => releaseBlock(tx, member, block));
};

const block = writes(PERMISSIONS.roomStatus)
  .use(ofRecord('room', 'roomId'))
  .route({
    summary:
      'Take a room out of order or service from a YYYY-MM-DD day (default today) to an end day, or open-ended',
  })
  .input(
    Within.extend({
      roomId: Id,
      kind: z.enum(BLOCK_KINDS).default('out_of_order'),
      fromDate: Day.optional(),
      toDate: Day.nullable().optional(),
      reason: Short.default(''),
    }),
  )
  .output(Block)
  .handler(async ({ input: { propertyId: _property, ...request }, context: { tx, member } }) =>
    blockRoom(tx, member, request),
  );

const unblock = writes(PERMISSIONS.roomStatus)
  .use(ofRecord('roomBlock'))
  .route({
    summary:
      'Release a room block; a started block returns the room dirty with a cleaning task and clears its maintenance out-of-order flag',
  })
  .input(Within.extend({ id: Id }))
  .output(Block)
  .handler(async ({ input, context: { tx, member } }) => {
    const [row] = await tx.select(columns).from(roomBlocks).where(eq(roomBlocks.id, input.id));
    const released = await releaseBlock(tx, member, found(row, 'block'));

    await orderLetGo(tx, released);

    return released;
  });

const blocks = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary:
      "List a property's room blocks, latest first, up to 500; open ones only unless open is false",
  })
  .input(z.object({ propertyId: Id, roomId: Id.optional(), open: z.boolean().default(true) }))
  .output(z.object({ items: z.array(Block.extend({ roomNumber: z.string() })) }))
  .handler(async ({ input, context: { tx } }) => ({
    items: await tx
      .select({ ...columns, roomNumber: rooms.number })
      .from(roomBlocks)
      .innerJoin(rooms, eq(rooms.id, roomBlocks.roomId))
      .where(
        and(
          eq(rooms.propertyId, input.propertyId),
          input.roomId ? eq(roomBlocks.roomId, input.roomId) : undefined,
          input.open ? isNull(roomBlocks.releasedAt) : undefined,
        ),
      )
      .orderBy(desc(roomBlocks.fromDate), desc(roomBlocks.id))
      .limit(500),
  }));

export const blockProcedures = { block, unblock, blocks };
