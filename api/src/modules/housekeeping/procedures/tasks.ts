import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { publishEvent } from '#/db/outbox.ts';
import { housekeepingTasks, PRIORITIES, TASK_TYPES } from '#/db/schema/operations.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { callsCore, writes } from '#/orpc.ts';
import { get, list } from '../queries/list.ts';
import { mine } from '../queries/mine.ts';
import { reportIssue } from '../services/issues.ts';
import { loadRoom } from '#/modules/rooms/services/status.ts';
import { found } from '#/lib/errors.ts';
import { Id, Text } from '#/lib/validation.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { assertAssignable, assigneeOf } from '#/modules/access/services/access.ts';
import {
  assertTaskIn,
  Checklist,
  createTask,
  lockTask,
  noteTask,
  saveTask,
  Task,
} from '../models/model.ts';
import { complete, inspect, reopen } from '../services/cleaning.ts';
import { inOrder } from '#/lib/sequence.ts';
import { summary } from '#/manifest/summaries.ts';

const create = callsCore(PERMISSIONS.housekeepingManage)
  .use(ofRecord('room', 'roomId'))
  .route({
    summary:
      'Create a housekeeping task for a room, optionally assigned, with a due ISO date-time and checklist (left out, its room type’s)',
  })
  .input(
    Within.extend({
      roomId: Id,
      type: z.enum(TASK_TYPES).default('stayover'),
      priority: z.enum(PRIORITIES).default('normal'),
      assigneeId: Id.nullable().default(null),
      dueAt: z.coerce.date().nullable().default(null),
      notes: Text.default(''),
      checklist: Checklist.optional(),
    }),
  )
  .output(Task)
  .handler(async ({ input: { propertyId: _property, ...input }, context: { member } }) => {
    const assignee = await assigneeOf(member.orgId, input.assigneeId, 'housekeeping');

    return withOrg(member.orgId, async (tx) => {
      const room = await loadRoom(tx, input.roomId);

      await assertAssignable(tx, assignee, room.propertyId);

      return createTask(tx, member, {
        ...input,
        propertyId: room.propertyId,
        roomNumber: room.number,
      });
    });
  });

type Assignment = {
  assigneeId: string | null;
  priority?: (typeof PRIORITIES)[number];
  dueAt?: Date | null;
};

/** Assigns one open or in-progress task, notifying a new assignee. */
const assignLocked = async (
  tx: Tx,
  member: PluginMember,
  id: string,
  fields: Assignment,
  assignee: Awaited<ReturnType<typeof assigneeOf>>,
) => {
  const before = await lockTask(tx, id);

  assertTaskIn(before, ['open', 'in_progress']);
  await assertAssignable(tx, assignee, before.propertyId);

  const task = await saveTask(tx, id, fields);

  if (task.assigneeId && task.assigneeId !== before.assigneeId) {
    await publishEvent(tx, {
      orgId: member.orgId,
      propertyId: task.propertyId,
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
      summary: summary('Housekeeping task assigned', {}),
      actorUserId: member.userId,
    });
  }

  return task;
};

/** Cancels one open or in-progress task. */
const cancelLocked = async (tx: Tx, member: PluginMember, id: string) => {
  assertTaskIn(await lockTask(tx, id), ['open', 'in_progress']);

  const cancelled = await saveTask(tx, id, { status: 'cancelled' });

  await noteTask(tx, member, cancelled, 'cancelled');

  return cancelled;
};

/** The ids, each once and in order, after checking the property has every one: else NOT_FOUND. */
const tasksIn = async (tx: Tx, propertyId: string, ids: string[]) => {
  const unique = [...new Set(ids)].toSorted();

  const owned = await tx
    .select({ id: housekeepingTasks.id })
    .from(housekeepingTasks)
    .where(
      and(inArray(housekeepingTasks.id, unique), eq(housekeepingTasks.propertyId, propertyId)),
    );

  if (owned.length !== unique.length) found(undefined, 'task');

  return unique;
};

const Many = z.object({ propertyId: Id, ids: z.array(Id).min(1).max(100) });

const assign = callsCore(PERMISSIONS.housekeepingManage)
  .use(ofRecord('housekeepingTask'))
  .route({
    summary:
      'Assign or unassign an open or in-progress task, set its priority or due time; notifies a new assignee',
  })
  .input(
    Within.extend({
      id: Id,
      assigneeId: Id.nullable(),
      priority: z.enum(PRIORITIES).optional(),
      dueAt: z.coerce.date().nullable().optional(),
    }),
  )
  .output(Task)
  .handler(async ({ input: { id, propertyId: _property, ...fields }, context: { member } }) => {
    const assignee = await assigneeOf(member.orgId, fields.assigneeId, 'housekeeping');

    return withOrg(member.orgId, async (tx) => {
      return assignLocked(tx, member, id, fields, assignee);
    });
  });

const start = writes(PERMISSIONS.housekeepingWork)
  .use(ofRecord('housekeepingTask'))
  .route({ summary: 'Start an open housekeeping task and assign it to the signed-in member' })
  .input(Within.extend({ id: Id }))
  .output(Task)
  .handler(async ({ input, context: { tx, member } }) => {
    const task = await lockTask(tx, input.id);

    assertTaskIn(task, ['open']);

    // Whoever does the work is on the task, whoever it was given to.
    const started = await saveTask(tx, task.id, {
      status: 'in_progress',
      startedAt: new Date(),
      assigneeId: member.userId,
    });

    await noteTask(tx, member, started, 'started');

    return started;
  });

const cancel = writes(PERMISSIONS.housekeepingManage)
  .use(ofRecord('housekeepingTask'))
  .route({ summary: 'Cancel an open or in-progress housekeeping task' })
  .input(Within.extend({ id: Id }))
  .output(Task)
  .handler(({ input, context: { tx, member } }) => cancelLocked(tx, member, input.id));

/**
 * Gives many of a property's open or in-progress tasks to one housekeeper, as one change: a task
 * it does not have is NOT_FOUND, and one that is done or cancelled refuses the whole batch.
 */
const assignMany = callsCore(PERMISSIONS.housekeepingManage)
  .use(inProperty())
  .route({ summary: "Assign many of a property's open or in-progress tasks at once; all or none" })
  .input(Many.extend({ assigneeId: Id.nullable() }))
  .output(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ input, context: { member } }) => {
    const assignee = await assigneeOf(member.orgId, input.assigneeId, 'housekeeping');

    return withOrg(member.orgId, async (tx) => {
      const ids = await tasksIn(tx, input.propertyId, input.ids);

      await assertAssignable(tx, assignee, input.propertyId);

      await inOrder(ids, (id) =>
        assignLocked(tx, member, id, { assigneeId: input.assigneeId }, assignee),
      );

      return { ids };
    });
  });

/** Cancels many of a property's open or in-progress tasks at once; all or none. */
const cancelMany = writes(PERMISSIONS.housekeepingManage)
  .use(inProperty())
  .route({ summary: "Cancel many of a property's open or in-progress tasks at once; all or none" })
  .input(Many)
  .output(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ input, context: { tx, member } }) => {
    const ids = await tasksIn(tx, input.propertyId, input.ids);

    await inOrder(ids, (id) => cancelLocked(tx, member, id));

    return { ids };
  });

export const housekeepingProcedures = {
  get,
  list,
  mine,
  create,
  assign,
  start,
  complete,
  inspect,
  reopen,
  cancel,
  assignMany,
  cancelMany,
  reportIssue,
};
