import { and, eq, inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { housekeepingTasks, maintenanceOrders } from '#/db/schema/operations.ts';
import type { roomBlocks, rooms } from '#/db/schema/property.ts';
import { createTask } from '../models/model.ts';

type Room = Pick<typeof rooms.$inferSelect, 'id' | 'number' | 'propertyId'>;

type Block = Pick<typeof roomBlocks.$inferSelect, 'reason' | 'createdBy' | 'maintenanceOrderId'>;

/**
 * What the cleaner reads: the repair or the reason that kept the room off sale, in the words
 * members wrote them, so the note is in their language.
 */
const noteFor = async (tx: Tx, block: Block) => {
  if (block.maintenanceOrderId) {
    const [order] = await tx
      .select({ number: maintenanceOrders.number, description: maintenanceOrders.description })
      .from(maintenanceOrders)
      .where(eq(maintenanceOrders.id, block.maintenanceOrderId));

    if (order) return `${order.number}: ${order.description}`;
  }

  return block.reason ?? '';
};

/**
 * A room a block gives back dirty gets one cleaning task, unless one is already open or under
 * way for it. The caller holds the room's lock, so two releases cannot both add one. The hourly
 * job has no member: the task is then the block owner's, who took the room off sale.
 */
export const cleanAfterBlock = async (
  tx: Tx,
  actor: { orgId: string; userId: string | null },
  change: { room: Room; block: Block },
) => {
  const { room, block } = change;

  const [waiting] = await tx
    .select({ id: housekeepingTasks.id })
    .from(housekeepingTasks)
    .where(
      and(
        eq(housekeepingTasks.roomId, room.id),
        inArray(housekeepingTasks.status, ['open', 'in_progress']),
      ),
    )
    .limit(1);

  if (waiting) return;

  await createTask(
    tx,
    { orgId: actor.orgId, userId: actor.userId ?? block.createdBy },
    {
      propertyId: room.propertyId,
      roomId: room.id,
      roomNumber: room.number,
      type: 'deep_clean',
      notes: await noteFor(tx, block),
    },
  );
};
