import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, gt, ne } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { housekeepingTasks, PRIORITIES, TASK_TYPES } from '#/db/schema/operations.ts';
import { writes } from '#/orpc.ts';
import { get, list } from './list.ts';
import { reportIssue } from './issues.ts';
import { loadProperty, rulesFor } from '../properties/properties.ts';
import { changeRoomStatus, loadRoom, lockRoom, type RoomStatus } from '../rooms/status.ts';
import { Id, Text } from '../shared.ts';
import {
  Checklist,
  createTask,
  lockTask,
  noteTask,
  Task,
  taskColumns,
  type TaskRow,
} from './model.ts';
import { fail, found } from '#/errors.ts';

const save = async (tx: Tx, id: string, fields: Partial<typeof housekeepingTasks.$inferInsert>) =>
  found(
    (
      await tx
        .update(housekeepingTasks)
        .set(fields)
        .where(eq(housekeepingTasks.id, id))
        .returning(taskColumns)
    )[0],
    'task',
  );

const assertIn = (task: TaskRow, statuses: TaskRow['status'][]) => {
  if (!statuses.includes(task.status)) {
    throw fail('WRONG_STATUS', `This task is ${task.status.replaceAll('_', ' ')}`, {
      status: task.status,
    });
  }
};

/**
 * Moves a room's status for cleaning work, only from the statuses that work may leave: a room a
 * guest has taken since, or one already past this step, stays as it is.
 */
const setRoom = async (
  tx: Tx,
  member: PluginMember,
  change: { roomId: string; from: RoomStatus[]; status: RoomStatus; reason: string },
) => {
  const room = await lockRoom(tx, change.roomId);

  if (change.from.includes(room.status)) await changeRoomStatus(tx, member, room, change);
};

/** Whether the room was cleaned again after this task was finished. */
const cleanedSince = async (tx: Tx, task: TaskRow) => {
  if (!task.completedAt) return false;

  const [later] = await tx
    .select({ id: housekeepingTasks.id })
    .from(housekeepingTasks)
    .where(
      and(
        eq(housekeepingTasks.roomId, task.roomId),
        ne(housekeepingTasks.id, task.id),
        gt(housekeepingTasks.completedAt, task.completedAt),
      ),
    )
    .limit(1);

  return later !== undefined;
};

const create = writes(PERMISSIONS.housekeepingManage)
  .input(
    z.object({
      roomId: Id,
      type: z.enum(TASK_TYPES).default('stayover'),
      priority: z.enum(PRIORITIES).default('normal'),
      assigneeId: Id.nullable().default(null),
      dueAt: z.coerce.date().nullable().default(null),
      notes: Text.default(''),
      checklist: Checklist.default([]),
    }),
  )
  .output(Task)
  .handler(async ({ input, context: { tx, member } }) => {
    const room = await loadRoom(tx, input.roomId);

    return createTask(tx, member, {
      ...input,
      propertyId: room.propertyId,
      roomNumber: room.number,
    });
  });

const assign = writes(PERMISSIONS.housekeepingManage)
  .input(
    z.object({
      id: Id,
      assigneeId: Id.nullable(),
      priority: z.enum(PRIORITIES).optional(),
      dueAt: z.coerce.date().nullable().optional(),
    }),
  )
  .output(Task)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const before = await lockTask(tx, id);

    assertIn(before, ['open', 'in_progress']);

    const task = await save(tx, id, fields);

    if (task.assigneeId && task.assigneeId !== before.assigneeId) {
      await publishEvent(tx, {
        orgId: member.orgId,
        type: 'pms.housekeeping.task_assigned',
        entityType: 'housekeeping_task',
        entityId: task.id,
        payload: {
          taskId: task.id,
          propertyId: task.propertyId,
          roomId: task.roomId,
          type: task.type,
          priority: task.priority,
          assigneeId: task.assigneeId,
        },
        summary: 'Housekeeping task assigned',
        actorUserId: member.userId,
      });
    }

    return task;
  });

const start = writes(PERMISSIONS.housekeepingWork)
  .input(z.object({ id: Id }))
  .output(Task)
  .handler(async ({ input, context: { tx, member } }) => {
    const task = await lockTask(tx, input.id);

    assertIn(task, ['open']);

    // Whoever does the work is on the task, whoever it was given to.
    const started = await save(tx, task.id, {
      status: 'in_progress',
      startedAt: new Date(),
      assigneeId: member.userId,
    });

    await noteTask(tx, member, started, 'started');

    return started;
  });

const complete = writes(PERMISSIONS.housekeepingWork)
  .input(z.object({ id: Id, checklist: Checklist.optional(), notes: Text.optional() }))
  .output(Task)
  .handler(async ({ input: { id, ...result }, context: { tx, member } }) => {
    const task = await lockTask(tx, id);

    assertIn(task, ['open', 'in_progress']);

    const property = await loadProperty(tx, task.propertyId);
    const { requireInspection } = await rulesFor(tx, member, property);

    const done = await save(tx, id, {
      ...result,
      status: requireInspection ? 'awaiting_inspection' : 'done',
      // No start means the time it took is not known, which the report must not read as zero.
      completedAt: new Date(),
      assigneeId: member.userId,
    });

    if (!requireInspection) {
      await setRoom(tx, member, {
        roomId: task.roomId,
        from: ['vacant_dirty'],
        status: 'vacant_clean',
        reason: 'Cleaned',
      });
    }

    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'pms.housekeeping.task_completed',
      entityType: 'housekeeping_task',
      entityId: done.id,
      payload: {
        taskId: done.id,
        propertyId: done.propertyId,
        roomId: done.roomId,
        type: done.type,
        assigneeId: done.assigneeId,
        awaitingInspection: requireInspection,
        completedAt: done.completedAt?.toISOString() ?? null,
      },
      summary: requireInspection ? 'Cleaned: waiting for inspection' : 'Cleaned',
      actorUserId: member.userId,
    });

    return done;
  });

const inspect = writes(PERMISSIONS.housekeepingInspect)
  .input(z.object({ id: Id, passed: z.boolean(), notes: Text.optional() }))
  .output(Task)
  .handler(async ({ input, context: { tx, member } }) => {
    const task = await lockTask(tx, input.id);

    assertIn(task, ['awaiting_inspection']);

    if (!input.passed) {
      const failed = await save(tx, task.id, {
        status: 'open',
        startedAt: null,
        completedAt: null,
        notes: input.notes,
        reopenedCount: task.reopenedCount + 1,
      });

      await noteTask(tx, member, failed, 'inspection_failed');

      return failed;
    }

    await setRoom(tx, member, {
      roomId: task.roomId,
      from: ['vacant_dirty', 'vacant_clean'],
      status: 'inspected',
      reason: 'Cleaned and inspected',
    });

    return save(tx, task.id, {
      status: 'done',
      inspectedAt: new Date(),
      inspectedBy: member.userId,
      notes: input.notes,
    });
  });

const reopen = writes(PERMISSIONS.housekeepingInspect)
  .input(z.object({ id: Id, notes: Text.optional() }))
  .output(Task)
  .handler(async ({ input, context: { tx, member } }) => {
    const task = await lockTask(tx, input.id);

    assertIn(task, ['done', 'awaiting_inspection']);

    // An old task reopened says nothing about a room that was cleaned again after it.
    if (!(await cleanedSince(tx, task))) {
      await setRoom(tx, member, {
        roomId: task.roomId,
        from: ['vacant_clean', 'inspected'],
        status: 'vacant_dirty',
        reason: 'Cleaning reopened',
      });
    }

    const reopened = await save(tx, task.id, {
      status: 'open',
      startedAt: null,
      completedAt: null,
      inspectedAt: null,
      inspectedBy: null,
      notes: input.notes,
      reopenedCount: task.reopenedCount + 1,
    });

    await noteTask(tx, member, reopened, 'reopened');

    return reopened;
  });

const cancel = writes(PERMISSIONS.housekeepingManage)
  .input(z.object({ id: Id }))
  .output(Task)
  .handler(async ({ input, context: { tx, member } }) => {
    assertIn(await lockTask(tx, input.id), ['open', 'in_progress']);

    const cancelled = await save(tx, input.id, { status: 'cancelled' });

    await noteTask(tx, member, cancelled, 'cancelled');

    return cancelled;
  });

export const housekeepingProcedures = {
  get,
  list,
  create,
  assign,
  start,
  complete,
  inspect,
  reopen,
  cancel,
  reportIssue,
};
