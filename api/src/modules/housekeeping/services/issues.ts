import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { ORDER_CATEGORIES, PRIORITIES } from '#/db/schema/operations.ts';
import { needs, writes } from '#/orpc.ts';
import { createOrder, Order } from '#/modules/maintenance/models/model.ts';
import { Id, Text } from '#/lib/validation.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { lockTask } from '../models/model.ts';

/**
 * A cleaner reports what is broken in the room they are cleaning. Taking the room off sale is
 * maintenance's call, so `outOfOrder` needs that permission too.
 */
export const reportIssue = writes(PERMISSIONS.housekeepingWork)
  .use(ofRecord('housekeepingTask'))
  .route({
    summary:
      "Open a maintenance order for a housekeeping task's room; outOfOrder also blocks the room from sale",
  })
  .input(
    Within.extend({
      id: Id,
      description: Text.min(1),
      category: z.enum(ORDER_CATEGORIES).default('other'),
      priority: z.enum(PRIORITIES).default('normal'),
      outOfOrder: z.boolean().default(false),
    }),
  )
  .output(Order)
  .handler(async ({ input: { id, propertyId: _property, ...issue }, context: { tx, member } }) => {
    if (issue.outOfOrder) needs(member, PERMISSIONS.maintenanceManage, 'take a room out of order');

    const task = await lockTask(tx, id);

    return createOrder(
      tx,
      member,
      {
        ...issue,
        propertyId: task.propertyId,
        roomId: task.roomId,
        asset: '',
        assigneeId: null,
        plannedStart: null,
        plannedEnd: null,
        housekeepingTaskId: task.id,
      },
      null,
    );
  });
