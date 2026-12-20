import type { PluginMember } from '@erxes/plugin-sdk';
import type { Actor } from '#/lib/actors.ts';
import { eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { type ChecklistLine, housekeepingTasks } from '#/db/schema/operations.ts';
import { rooms, roomTypes } from '#/db/schema/property.ts';
import { fail, found } from '#/lib/errors.ts';
import { summary } from '#/manifest/summaries.ts';

const { orgId, ...columns } = getTableColumns(housekeepingTasks);

export const taskColumns = columns;

export type TaskRow = Omit<typeof housekeepingTasks.$inferSelect, 'orgId'>;

const TASK_SUMMARIES = {
  checkout: 'Housekeeping: checkout for room {{room}}',
  stayover: 'Housekeeping: stayover for room {{room}}',
  deep_clean: 'Housekeeping: deep clean for room {{room}}',
  touch_up: 'Housekeeping: touch up for room {{room}}',
} as const satisfies Record<TaskRow['type'], string>;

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
    'task',
  );

/** A step of the work that publishes no event, kept for the record: who, when, what. */
export const noteTask = (
  tx: Tx,
  member: PluginMember,
  task: TaskRow,
  step: 'started' | 'cancelled' | 'reopened' | 'inspection_failed',
) =>
  recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: `pms.housekeeping.task_${step}`,
    targetType: 'housekeeping_task',
    targetId: task.id,
    changes: { roomId: task.roomId, type: task.type, status: task.status },
  });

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

/** The cleaning checklist set on the room's type, each line still to do. */
const checklistOfRoom = async (tx: Tx, roomId: string): Promise<ChecklistLine[]> => {
  const [room] = await tx
    .select({ lines: roomTypes.cleaningChecklist })
    .from(rooms)
    .innerJoin(roomTypes, eq(roomTypes.id, rooms.roomTypeId))
    .where(eq(rooms.id, roomId));

  return (room?.lines ?? []).map((label) => ({ label, done: false }));
};

export const createTask = async (tx: Tx, member: Actor, request: TaskRequest) => {
  const { roomNumber, ...fields } = request;
  const checklist = fields.checklist ?? (await checklistOfRoom(tx, fields.roomId));

  const [saved] = await tx
    .insert(housekeepingTasks)
    .values({ ...fields, checklist, orgId: member.orgId, createdBy: member.userId })
    .returning(columns);

  const task = found(saved, 'task');

  await publishEvent(tx, {
    orgId: member.orgId,
    propertyId: task.propertyId,
    type: 'pms.housekeeping.task_created',
    entityType: 'housekeeping_task',
    entityId: task.id,
    payload: {
      taskId: task.id,
      propertyId: task.propertyId,
      roomId: task.roomId,
      type: task.type,
      priority: task.priority,
      assigneeId: task.assigneeId,
      dueAt: task.dueAt?.toISOString() ?? null,
    },
    summary: summary(TASK_SUMMARIES[task.type], { room: roomNumber }),
    actorUserId: member.userId,
  });

  return task;
};

export const saveTask = async (
  tx: Tx,
  id: string,
  fields: Partial<typeof housekeepingTasks.$inferInsert>,
) =>
  found(
    (
      await tx
        .update(housekeepingTasks)
        .set(fields)
        .where(eq(housekeepingTasks.id, id))
        .returning(columns)
    )[0],
    'task',
  );

export const assertTaskIn = (task: TaskRow, statuses: TaskRow['status'][]) => {
  if (!statuses.includes(task.status)) {
    throw fail('WRONG_STATUS', `This task is ${task.status.replaceAll('_', ' ')}`, {
      status: task.status,
    });
  }
};
