import { and, eq, isNotNull, isNull, lte } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { properties, roomBlocks, rooms } from '#/db/schema/property.ts';
import { todayIn } from '#/lib/dates.ts';
import { inOrder } from '#/lib/sequence.ts';
import {
  announce,
  blockColumns,
  blockedCause,
  orderLetGo,
  releaseBlock,
} from '../procedures/blocks.ts';
import { roomColumns } from './status.ts';

const MOST = 200;

type Property = Pick<typeof properties.$inferSelect, 'id' | 'timezone'>;

const blocksOf = (tx: Tx) =>
  tx
    .select({ block: blockColumns, room: roomColumns })
    .from(roomBlocks)
    .innerJoin(rooms, eq(rooms.id, roomBlocks.roomId))
    .$dynamic();

/** Blocks planned ahead whose first day has come: the room's timeline and the notice hear it. */
const startDue = async (tx: Tx, orgId: string, property: Property, today: string) => {
  const due = await blocksOf(tx)
    .where(
      and(
        eq(rooms.propertyId, property.id),
        isNull(roomBlocks.releasedAt),
        isNull(roomBlocks.announcedAt),
        lte(roomBlocks.fromDate, today),
      ),
    )
    .limit(MOST);

  await inOrder(due, async ({ block, room }) => {
    await tx.update(roomBlocks).set({ announcedAt: new Date() }).where(eq(roomBlocks.id, block.id));
    await announce(
      tx,
      { orgId, userId: null },
      {
        room,
        from: room.status,
        to: block.kind,
        cause: blockedCause(block),
        reason: block.reason,
      },
    );
  });

  return due.length;
};

/** Blocks whose last day has passed give their rooms back, dirty, as a release by hand does. */
const endDue = async (tx: Tx, orgId: string, property: Property, today: string) => {
  const due = await blocksOf(tx)
    .where(
      and(
        eq(rooms.propertyId, property.id),
        isNull(roomBlocks.releasedAt),
        isNotNull(roomBlocks.toDate),
        lte(roomBlocks.toDate, today),
      ),
    )
    .limit(MOST);

  await inOrder(due, async ({ block }) => {
    await orderLetGo(tx, await releaseBlock(tx, { orgId, userId: null }, block));
  });

  return due.length;
};

/** Moves every open property's blocks to today: starts announced, ended ones released. */
export const settleBlocks = (orgId: string, now = new Date()) =>
  withOrg(orgId, async (tx) => {
    const open = await tx
      .select({ id: properties.id, timezone: properties.timezone })
      .from(properties)
      .where(isNull(properties.archivedAt));

    let settled = 0;

    await inOrder(open, async (property) => {
      const today = todayIn(property.timezone, now);

      settled += await endDue(tx, orgId, property, today);
      settled += await startDue(tx, orgId, property, today);
    });

    return settled;
  });
