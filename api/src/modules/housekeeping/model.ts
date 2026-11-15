import type { PluginMember } from '@erxes/plugin-sdk';
import { eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { type ChecklistLine, housekeepingTasks } from '#/db/schema/operations.ts';
import { found } from '../shared.ts';

const { orgId, ...columns } = getTableColumns(housekeepingTasks);

export const taskColumns = columns;

export type TaskRow = Omit<typeof housekeepingTasks.$inferSelect, 'orgId'>;

export const Checklist = z
  .array(z.object({ label: z.string().trim().min(1).max(200), done: z.boolean().default(false) }))
  .max(50);

export const Task = createSelectSchema(housekeepingTasks, { checklist: Checklist }).omit({
  orgId: true,
});

export const lockTask = async (tx: Tx, id: string) =>
  found(
    (
      await tx
        .select(columns)
        .from(housekeepingTasks)
        .where(eq(housekeepingTasks.id, id))
        .for('update')
    )[0],
    'No such task',
  );

export interface TaskRequest {
  propertyId: string;
  roomId: string;
  roomNumber: string;
  type: TaskRow['type'];
  priority?: TaskRow['priority'];
  assigneeId?: string | null;
  dueAt?: Date | null;
  stayId?: string | null;
  notes?: string;
  checklist?: ChecklistLine[];
}

export const createTask = async (tx: Tx, member: PluginMember, request: TaskRequest) => {
  const { roomNumber, ...fields } = request;

  const [saved] = await tx
    .insert(housekeepingTasks)
    .values({ ...fields, orgId: member.orgId, createdBy: member.userId })
    .returning(columns);

  const task = found(saved, 'The task was not saved');

  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'pms.housekeeping.task_created',
    entityType: 'housekeeping_task',
    entityId: task.id,
    alsoAbout: [{ entityType: 'room', entityId: task.roomId }],
    payload: {
      taskId: task.id,
      propertyId: task.propertyId,
      roomId: task.roomId,
      type: task.type,
      priority: task.priority,
      assigneeId: task.assigneeId,
      dueAt: task.dueAt?.toISOString() ?? null,
    },
    summary: `Housekeeping: ${task.type.replace('_', ' ')} for room ${roomNumber}`,
    actorUserId: member.userId,
  });

  return task;
};
