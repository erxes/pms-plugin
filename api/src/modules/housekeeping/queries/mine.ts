import { and, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { housekeepingTasks } from '#/db/schema/operations.ts';
import { properties, rooms, roomTypes, ROOM_STATES } from '#/db/schema/property.ts';
import { Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import { Id } from '#/lib/validation.ts';
import { reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { stateOn } from '#/modules/rooms/services/status.ts';
import { Task, taskColumns } from '../models/model.ts';

const Mine = Task.extend({
  roomNumber: z.string(),
  roomState: z.enum(ROOM_STATES),
  roomTypeName: z.string(),
  propertyName: z.string(),
  arrivingToday: z.boolean(),
});

const today = sql`(now() at time zone ${properties.timezone})::date`;

const arrivingToday = sql<boolean>`exists (
  select 1 from pms_reservations r
  where r.room_id = ${housekeepingTasks.roomId} and r.check_in = ${today}
    and (r.status = 'confirmed' or (r.status = 'pending' and r.held_until > now()))
)`;

export const mine = reads([PERMISSIONS.housekeepingWork, PERMISSIONS.housekeepingInspect])
  .use(inProperty())
  .route({
    summary:
      'List the cleaning and inspection tasks the member can work today in a property, most urgent first',
  })
  .input(Page.extend({ propertyId: Id }))
  .output(pageOutput(Mine))
  .handler(async ({ input, context: { tx, member } }) => {
    const tasks = housekeepingTasks;

    const cleaning = member.can(PERMISSIONS.housekeepingWork)
      ? or(
          and(eq(tasks.assigneeId, member.userId), inArray(tasks.status, ['open', 'in_progress'])),
          and(isNull(tasks.assigneeId), eq(tasks.status, 'open')),
        )
      : undefined;

    const inspection = member.can(PERMISSIONS.housekeepingInspect)
      ? eq(tasks.status, 'awaiting_inspection')
      : undefined;

    const queue = tx.$with('my_tasks').as(
      tx
        .select({
          ...taskColumns,
          roomState: stateOn(today).as('room_state'),
          roomNumber: sql<string>`${rooms.number}`.as('room_number'),
          roomTypeName: sql<string>`${roomTypes.name}`.as('room_type_name'),
          propertyName: sql<string>`${properties.name}`.as('property_name'),
          arrivingToday: arrivingToday.as('arriving_today'),
          position: sql<number>`row_number() over (order by
        case ${tasks.priority} when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
        ${arrivingToday} desc, (${tasks.type} = 'checkout') desc, ${tasks.dueAt} nulls last,
        ${tasks.createdAt}, ${tasks.id})`.as('position'),
        })
        .from(tasks)
        .innerJoin(rooms, eq(rooms.id, tasks.roomId))
        .innerJoin(roomTypes, eq(roomTypes.id, rooms.roomTypeId))
        .innerJoin(properties, eq(properties.id, tasks.propertyId))
        .where(
          and(
            or(cleaning, inspection),
            eq(tasks.propertyId, input.propertyId),
            or(
              isNull(tasks.dueAt),
              sql`(${tasks.dueAt} at time zone ${properties.timezone})::date <= ${today}`,
            ),
          ),
        ),
    );

    const rows = await tx
      .with(queue)
      .select()
      .from(queue)
      .where(
        input.cursor
          ? gt(queue.position, sql`(select position from my_tasks where id = ${input.cursor})`)
          : undefined,
      )
      .orderBy(queue.position)
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });
