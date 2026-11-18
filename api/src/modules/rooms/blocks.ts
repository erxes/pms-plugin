import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, getTableColumns, isNull } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { BLOCK_KINDS, roomBlocks, rooms } from '#/db/schema/property.ts';
import { todayIn } from '#/lib/dates.ts';
import { inOrder } from '#/lib/sequence.ts';
import { reads, writes } from '#/orpc.ts';
import { assertNotOversold, lockRoomType, reservationsInRoom } from '../inventory/availability.ts';
import { loadProperty } from '../properties/properties.ts';
import { Day, Id, Short } from '../shared.ts';
import { loadRoom, type RoomRow, type RoomState, statusSummary } from './status.ts';
import { fail, found } from '#/errors.ts';

const { orgId, ...columns } = getTableColumns(roomBlocks);

export const Block = createSelectSchema(roomBlocks).omit({ orgId: true });

export type BlockRow = Omit<typeof roomBlocks.$inferSelect, 'orgId'>;

const FOREVER = '9999-12-31';

export interface BlockRequest {
  roomId: string;
  kind: (typeof BLOCK_KINDS)[number];
  fromDate?: string;
  toDate?: string | null;
  reason: string;
  maintenanceOrderId?: string | null;
}

const coversToday = (block: Pick<BlockRow, 'fromDate' | 'toDate'>, today: string) =>
  block.fromDate <= today && (block.toDate === null || block.toDate > today);

const announce = async (
  tx: Tx,
  member: PluginMember,
  change: { room: RoomRow; from: RoomState; to: RoomState; reason: string },
) => {
  const { room, from, to, reason } = change;

  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'pms.room.status_changed',
    entityType: 'room',
    entityId: room.id,
    payload: {
      roomId: room.id,
      number: room.number,
      propertyId: room.propertyId,
      from,
      to,
      reason,
    },
    summary: statusSummary(room.number, from, to, reason),
    actorUserId: member.userId,
  });
};

export const blockRoom = async (tx: Tx, member: PluginMember, request: BlockRequest) => {
  const room = await loadRoom(tx, request.roomId);
  const property = await loadProperty(tx, room.propertyId);
  const today = todayIn(property.timezone);
  const fromDate = request.fromDate ?? today;
  const toDate = request.toDate ?? null;

  if (toDate !== null && toDate <= fromDate)
    throw fail('ENDS_BEFORE_START', 'The block must end after it starts');

  const roomType = await lockRoomType(tx, room.roomTypeId);

  const [taken] = await reservationsInRoom(tx, {
    room,
    checkIn: fromDate,
    checkOut: toDate ?? FOREVER,
  });

  if (taken) {
    throw fail('ROOM_TAKEN', `Move ${taken.number} out of room ${room.number} first`, {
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

  if (coversToday(block, today)) {
    await announce(tx, member, {
      room,
      from: room.status,
      to: block.kind,
      reason: block.reason || 'Blocked',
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

export const releaseBlock = async (tx: Tx, member: PluginMember, block: BlockRow) => {
  if (block.releasedAt) return block;

  const room = await loadRoom(tx, block.roomId);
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

  if (coversToday(block, today)) {
    const status = room.status === 'occupied' ? room.status : 'vacant_dirty';

    await tx.update(rooms).set({ status }).where(eq(rooms.id, room.id));
    await announce(tx, member, {
      room,
      from: block.kind,
      to: status,
      reason: 'Back in service: clean before selling',
    });
  }

  return found(saved, 'block');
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
  .input(
    z.object({
      roomId: Id,
      kind: z.enum(BLOCK_KINDS).default('out_of_order'),
      fromDate: Day.optional(),
      toDate: Day.nullable().optional(),
      reason: Short.default(''),
    }),
  )
  .output(Block)
  .handler(async ({ input, context: { tx, member } }) => blockRoom(tx, member, input));

const unblock = writes(PERMISSIONS.roomStatus)
  .input(z.object({ id: Id }))
  .output(Block)
  .handler(async ({ input, context: { tx, member } }) => {
    const [row] = await tx.select(columns).from(roomBlocks).where(eq(roomBlocks.id, input.id));

    return releaseBlock(tx, member, found(row, 'block'));
  });

const blocks = reads(PERMISSIONS.view)
  .input(z.object({ propertyId: Id, open: z.boolean().default(true) }))
  .output(z.object({ items: z.array(Block.extend({ roomNumber: z.string() })) }))
  .handler(async ({ input, context: { tx } }) => ({
    items: await tx
      .select({ ...columns, roomNumber: rooms.number })
      .from(roomBlocks)
      .innerJoin(rooms, eq(rooms.id, roomBlocks.roomId))
      .where(
        and(
          eq(rooms.propertyId, input.propertyId),
          input.open ? isNull(roomBlocks.releasedAt) : undefined,
        ),
      )
      .orderBy(desc(roomBlocks.fromDate), desc(roomBlocks.id))
      .limit(500),
  }));

export const blockProcedures = { block, unblock, blocks };
