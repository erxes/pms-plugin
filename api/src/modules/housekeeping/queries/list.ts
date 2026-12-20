import { and, eq, inArray, notInArray, type SQL, sql } from 'drizzle-orm';
import { alias, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { housekeepingTasks, TASK_STATUSES } from '#/db/schema/operations.ts';
import { properties, rooms } from '#/db/schema/property.ts';
import { found } from '#/lib/errors.ts';
import { reads } from '#/orpc.ts';
import { type FilterFields, Narrow, narrowed, usesFilterField } from '#/modules/listFilter.ts';
import { Id } from '#/lib/validation.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import { Task, taskColumns } from '../models/model.ts';

const Listed = Task.extend({ roomNumber: z.string(), propertyName: z.string() });

const FILTER: FilterFields = {
  'subject.roomNumber': { expr: rooms.number, type: 'text' },
  'subject.type': { expr: housekeepingTasks.type, type: 'select' },
  'subject.status': { expr: housekeepingTasks.status, type: 'select' },
  'subject.priority': { expr: housekeepingTasks.priority, type: 'select' },
  'subject.assigneeId': { expr: housekeepingTasks.assigneeId, type: 'member' },
  'subject.dueAt': { expr: housekeepingTasks.dueAt, type: 'date' },
  'subject.createdAt': { expr: housekeepingTasks.createdAt, type: 'date' },
};

/** Done and cancelled tasks: the list hides them unless it is asked for a status. */
const CLOSED = ['done', 'cancelled'] as const;

/**
 * Where a task sorts, every key ascending: open work first, the most urgent and the soonest due
 * first, then the newest; done and cancelled tasks after it, newest first.
 */
const sortKey = (
  task: Record<'status' | 'priority' | 'dueAt' | 'createdAt' | 'id', AnyPgColumn>,
): SQL => {
  const closed = inArray(task.status, [...CLOSED]);

  return sql.join(
    [
      sql`case when ${closed} then 1 else 0 end`,
      sql`case when ${closed} then 0 else case ${task.priority} when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end end`,
      sql`case when ${closed} then 'infinity'::timestamptz else coalesce(${task.dueAt}, 'infinity'::timestamptz) end`,
      sql`-extract(epoch from ${task.createdAt})`,
      task.id,
    ],
    sql`, `,
  );
};

const atCursor = alias(housekeepingTasks, 'at_cursor');

const selectListed = (tx: Tx) =>
  tx
    .select({ ...taskColumns, roomNumber: rooms.number, propertyName: properties.name })
    .from(housekeepingTasks)
    .innerJoin(rooms, eq(rooms.id, housekeepingTasks.roomId))
    .innerJoin(properties, eq(properties.id, housekeepingTasks.propertyId));

export const get = reads(PERMISSIONS.housekeepingView)
  .use(ofRecord('housekeepingTask'))
  .route({ summary: 'Get one housekeeping task by id, with its room number and property name' })
  .input(Within.extend({ id: Id }))
  .output(Listed)
  .handler(async ({ input, context: { tx } }) =>
    found((await selectListed(tx).where(eq(housekeepingTasks.id, input.id)))[0], 'task'),
  );

export const list = reads(PERMISSIONS.housekeepingView)
  .use(inProperty())
  .route({
    summary:
      'List a property’s housekeeping tasks, open ones first by priority then deadline; done and cancelled ones only when a status is asked for. Filter by room, statuses, assignee or search',
  })
  .input(
    Page.extend(Narrow.shape).extend({
      propertyId: Id,
      statuses: z.array(z.enum(TASK_STATUSES)).max(5).optional(),
      assigneeId: Id.optional(),
      roomId: Id.optional(),
    }),
  )
  .output(pageOutput(Listed))
  .handler(async ({ input, context: { tx, member } }) => {
    const query = selectListed(tx).where(
      and(
        eq(housekeepingTasks.propertyId, input.propertyId),
        narrowed(input, {
          fields: FILTER,
          search: [rooms.number, housekeepingTasks.notes],
          userId: member.userId,
        }),
        input.statuses?.length
          ? inArray(housekeepingTasks.status, input.statuses)
          : usesFilterField(input.filter, 'subject.status')
            ? undefined
            : notInArray(housekeepingTasks.status, [...CLOSED]),
        input.assigneeId ? eq(housekeepingTasks.assigneeId, input.assigneeId) : undefined,
        input.roomId ? eq(housekeepingTasks.roomId, input.roomId) : undefined,
        input.cursor
          ? sql`(${sortKey(housekeepingTasks)}) > (select ${sortKey(atCursor)} from ${housekeepingTasks} as ${atCursor} where ${atCursor.id} = ${input.cursor})`
          : undefined,
      ),
    );

    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query.orderBy(sortKey(housekeepingTasks)).limit(input.limit + 1);

    return { ...pageOf(rows, input.limit), ...total };
  });
