import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, gt, ne } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { housekeepingTasks } from '#/db/schema/operations.ts';
import { writes } from '#/orpc.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { changeRoomStatus, lockRoom, type RoomStatus } from '#/modules/rooms/services/status.ts';
import { Id, Text } from '#/lib/validation.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import {
  assertTaskIn,
  Checklist,
  lockTask,
  noteTask,
  saveTask,
  Task,
  type TaskRow,
} from '../models/model.ts';
import { roomCause, type RoomCause, summary } from '#/manifest/summaries.ts';

/**
 * Moves a room's status for cleaning work, only from the statuses that work may leave: a room a
 * guest has taken since, or one already past this step, stays as it is.
 */
const setRoom = async (
  tx: Tx,
  member: PluginMember,
  change: { roomId: string; from: RoomStatus[]; status: RoomStatus; cause: RoomCause },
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

export const complete = writes(PERMISSIONS.housekeepingWork)
  .use(ofRecord('housekeepingTask'))
  .route({
    summary:
      'Finish a cleaning task; marks a dirty room clean, or awaits inspection if the property requires it',
  })
  .input(Within.extend({ id: Id, checklist: Checklist.optional(), notes: Text.optional() }))
  .output(Task)
  .handler(async ({ input: { id, propertyId: _property, ...result }, context: { tx, member } }) => {
    const task = await lockTask(tx, id);

    assertTaskIn(task, ['open', 'in_progress']);

    const property = await loadProperty(tx, task.propertyId);
    const { requireInspection } = await rulesFor(tx, property);

    const done = await saveTask(tx, id, {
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
        cause: roomCause('is vacant and clean: Cleaned', {}),
      });
    }

    await publishEvent(tx, {
      orgId: member.orgId,
      propertyId: done.propertyId,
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
      summary: summary(requireInspection ? 'Cleaned: waiting for inspection' : 'Cleaned', {}),
      actorUserId: member.userId,
    });

    return done;
  });

export const inspect = writes(PERMISSIONS.housekeepingInspect)
  .use(ofRecord('housekeepingTask'))
  .route({
    summary:
      'Pass or fail a cleaned task awaiting inspection; a pass marks the room inspected, a fail reopens it',
  })
  .input(Within.extend({ id: Id, passed: z.boolean(), notes: Text.optional() }))
  .output(Task)
  .handler(async ({ input, context: { tx, member } }) => {
    const task = await lockTask(tx, input.id);

    assertTaskIn(task, ['awaiting_inspection']);

    if (!input.passed) {
      const failed = await saveTask(tx, task.id, {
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
      cause: roomCause('is inspected: Cleaned and inspected', {}),
    });

    return saveTask(tx, task.id, {
      status: 'done',
      inspectedAt: new Date(),
      inspectedBy: member.userId,
      notes: input.notes,
    });
  });

export const reopen = writes(PERMISSIONS.housekeepingInspect)
  .use(ofRecord('housekeepingTask'))
  .route({
    summary:
      'Reopen a done or awaiting-inspection task and mark its room dirty unless it was cleaned again since',
  })
  .input(Within.extend({ id: Id, notes: Text.optional() }))
  .output(Task)
  .handler(async ({ input, context: { tx, member } }) => {
    const task = await lockTask(tx, input.id);

    assertTaskIn(task, ['done', 'awaiting_inspection']);

    // An old task reopened says nothing about a room that was cleaned again after it.
    if (!(await cleanedSince(tx, task))) {
      await setRoom(tx, member, {
        roomId: task.roomId,
        from: ['vacant_clean', 'inspected'],
        status: 'vacant_dirty',
        cause: roomCause('is vacant and dirty: Cleaning reopened', {}),
      });
    }

    const reopened = await saveTask(tx, task.id, {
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
