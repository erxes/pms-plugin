import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { housekeepingTasks } from '#/db/schema/operations.ts';
import type { rooms } from '#/db/schema/property.ts';
import { createTask, saveTask, taskColumns } from '../models/model.ts';

type Room = Pick<typeof rooms.$inferSelect, 'id' | 'number' | 'propertyId'>;

/**
 * A room a guest leaves needs one departure clean. A task already open or under way for the
 * room becomes that clean, keeping its cleaner and due time, so housekeeping never sees the room
 * twice. A task waiting for inspection was finished before the guest left, so a new one is added.
 */
export const cleanAfterDeparture = async (
  tx: Tx,
  member: PluginMember,
  departure: { room: Room; stayId: string },
) => {
  const { room, stayId } = departure;

  const [waiting] = await tx
    .select(taskColumns)
    .from(housekeepingTasks)
    .where(
      and(
        eq(housekeepingTasks.roomId, room.id),
        inArray(housekeepingTasks.status, ['open', 'in_progress']),
      ),
    )
    .limit(1)
    .for('update');

  if (waiting) return saveTask(tx, waiting.id, { type: 'checkout', stayId });

  return createTask(tx, member, {
    propertyId: room.propertyId,
    roomId: room.id,
    roomNumber: room.number,
    type: 'checkout',
    stayId,
  });
};
