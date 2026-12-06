import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { housekeepingTasks, TASK_STATUSES } from '#/db/schema/operations.ts';
import { properties, rooms } from '#/db/schema/property.ts';
import { found } from '#/lib/errors.ts';
import { reads } from '#/orpc.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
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
      'List a property’s housekeeping tasks, newest first; filter by room, statuses, assignee or search',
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
        input.statuses?.length ? inArray(housekeepingTasks.status, input.statuses) : undefined,
        input.assigneeId ? eq(housekeepingTasks.assigneeId, input.assigneeId) : undefined,
        input.roomId ? eq(housekeepingTasks.roomId, input.roomId) : undefined,
        input.cursor
          ? sql`(${housekeepingTasks.createdAt}, ${housekeepingTasks.id}) < (select t.created_at, t.id from pms_housekeeping_tasks t where t.id = ${input.cursor})`
          : undefined,
      ),
    );

    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(housekeepingTasks.createdAt), desc(housekeepingTasks.id))
      .limit(input.limit + 1);

    return { ...pageOf(rows, input.limit), ...total };
  });
