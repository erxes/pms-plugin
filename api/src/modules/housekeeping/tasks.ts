import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type FilterFields, Narrow, narrowed } from '../listFilter.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import {
  housekeepingTasks,
  ORDER_CATEGORIES,
  PRIORITIES,
  TASK_STATUSES,
  TASK_TYPES,
} from '#/db/schema/operations.ts';
import { properties, rooms } from '#/db/schema/property.ts';
import { reads, writes } from '#/orpc.ts';
import { createOrder, Order } from '../maintenance/model.ts';
import { loadProperty, rulesFor } from '../properties/properties.ts';
import { changeRoomStatus, loadRoom, type RoomStatus } from '../rooms/status.ts';
import { conflict, found, Id, Page, pageOf, Text } from '../shared.ts';
import { Checklist, createTask, lockTask, Task, taskColumns, type TaskRow } from './model.ts';

const Listed = Task.extend({ roomNumber: z.string(), propertyName: z.string() });

const save = async (tx: Tx, id: string, fields: Partial<typeof housekeepingTasks.$inferInsert>) =>
  found(
    (
      await tx
        .update(housekeepingTasks)
        .set(fields)
        .where(eq(housekeepingTasks.id, id))
        .returning(taskColumns)
    )[0],
    'No such task',
  );

const assertIn = (task: TaskRow, statuses: TaskRow['status'][]) => {
  if (!statuses.includes(task.status)) {
    throw conflict(`This task is ${task.status.replaceAll('_', ' ')}`, {
      code: 'WRONG_STATUS',
      status: task.status,
    });
  }
};

const setVacantRoom = async (
  tx: Tx,
  member: PluginMember,
  change: { roomId: string; status: RoomStatus; reason: string },
) => {
  const room = await loadRoom(tx, change.roomId);

  if (room.status !== 'occupied') await changeRoomStatus(tx, member, room, change);
};

const FILTER: FilterFields = {
  'subject.roomNumber': { expr: rooms.number, type: 'text' },
  'subject.propertyId': { expr: housekeepingTasks.propertyId, type: 'select' },
  'subject.type': { expr: housekeepingTasks.type, type: 'select' },
  'subject.status': { expr: housekeepingTasks.status, type: 'select' },
  'subject.priority': { expr: housekeepingTasks.priority, type: 'select' },
  'subject.assigneeId': { expr: housekeepingTasks.assigneeId, type: 'member' },
  'subject.dueAt': { expr: housekeepingTasks.dueAt, type: 'date' },
  'subject.createdAt': { expr: housekeepingTasks.createdAt, type: 'date' },
};

const selectListed = (tx: Tx) =>
  tx
    .select({ ...taskColumns, roomNumber: rooms.number, propertyName: properties.name })
    .from(housekeepingTasks)
    .innerJoin(rooms, eq(rooms.id, housekeepingTasks.roomId))
    .innerJoin(properties, eq(properties.id, housekeepingTasks.propertyId));

const get = reads(PERMISSIONS.housekeepingView)
  .input(z.object({ id: Id }))
  .output(Listed)
  .handler(async ({ input, context: { tx } }) =>
    found((await selectListed(tx).where(eq(housekeepingTasks.id, input.id)))[0], 'No such task'),
  );

const list = reads(PERMISSIONS.housekeepingView)
  .input(
    Page.extend(Narrow.shape).extend({
      propertyId: Id.optional(),
      statuses: z.array(z.enum(TASK_STATUSES)).max(5).optional(),
      assigneeId: Id.optional(),
      roomId: Id.optional(),
    }),
  )
  .output(z.object({ items: z.array(Listed), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const rows = await selectListed(tx)
      .where(
        and(
          input.propertyId ? eq(housekeepingTasks.propertyId, input.propertyId) : undefined,
          narrowed(input, {
            fields: FILTER,
            search: [rooms.number, housekeepingTasks.notes],
            userId: member.userId,
          }),
          input.statuses?.length ? inArray(housekeepingTasks.status, input.statuses) : undefined,
          input.assigneeId ? eq(housekeepingTasks.assigneeId, input.assigneeId) : undefined,
          input.roomId ? eq(housekeepingTasks.roomId, input.roomId) : undefined,
          input.cursor
            ? sql`(${housekeepingTasks.createdAt}, ${housekeepingTasks.id}) < (select t.created_at, t.id from pms_housekeeping_tasks t where t.id = ${input.cursor})`
            : undefined,
        ),
      )
      .orderBy(desc(housekeepingTasks.createdAt), desc(housekeepingTasks.id))
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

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

    return save(tx, task.id, {
      status: 'in_progress',
      startedAt: new Date(),
      assigneeId: task.assigneeId ?? member.userId,
    });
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
      startedAt: task.startedAt ?? new Date(),
      completedAt: new Date(),
      assigneeId: task.assigneeId ?? member.userId,
    });

    if (!requireInspection) {
      await setVacantRoom(tx, member, {
        roomId: task.roomId,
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
      return save(tx, task.id, {
        status: 'open',
        completedAt: null,
        notes: input.notes,
        reopenedCount: task.reopenedCount + 1,
      });
    }

    await setVacantRoom(tx, member, {
      roomId: task.roomId,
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
    await setVacantRoom(tx, member, {
      roomId: task.roomId,
      status: 'vacant_dirty',
      reason: 'Cleaning reopened',
    });

    return save(tx, task.id, {
      status: 'open',
      completedAt: null,
      inspectedAt: null,
      inspectedBy: null,
      notes: input.notes,
      reopenedCount: task.reopenedCount + 1,
    });
  });

const cancel = writes(PERMISSIONS.housekeepingManage)
  .input(z.object({ id: Id }))
  .output(Task)
  .handler(async ({ input, context: { tx } }) => {
    assertIn(await lockTask(tx, input.id), ['open', 'in_progress']);

    return save(tx, input.id, { status: 'cancelled' });
  });

const reportIssue = writes(PERMISSIONS.housekeepingWork)
  .input(
    z.object({
      id: Id,
      description: Text.min(1),
      category: z.enum(ORDER_CATEGORIES).default('other'),
      priority: z.enum(PRIORITIES).default('normal'),
      outOfOrder: z.boolean().default(false),
    }),
  )
  .output(Order)
  .handler(async ({ input: { id, ...issue }, context: { tx, member } }) => {
    const task = await lockTask(tx, id);

    return createOrder(tx, member, {
      ...issue,
      propertyId: task.propertyId,
      roomId: task.roomId,
      asset: '',
      assigneeId: null,
      plannedStart: null,
      plannedEnd: null,
      housekeepingTaskId: task.id,
    });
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
