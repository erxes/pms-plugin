import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { maintenanceOrders } from '#/db/schema/operations.ts';
import { callsCore, writes } from '#/orpc.ts';
import { releaseBlocksOf } from '#/modules/rooms/procedures/blocks.ts';
import { changesSomething, Id, Money, NOTHING_TO_CHANGE, Short, Text } from '#/lib/validation.ts';
import {
  assertPlanned,
  blockFor,
  createOrder,
  lockOrder,
  Order,
  orderColumns,
  OrderInput,
  type OrderRow,
} from '../models/model.ts';
import { fail, found } from '#/lib/errors.ts';
import { get, list } from '../queries/list.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { assertAssignable, assigneeOf } from '#/modules/access/services/access.ts';
import { summary } from '#/manifest/summaries.ts';

const save = async (tx: Tx, id: string, fields: Partial<typeof maintenanceOrders.$inferInsert>) =>
  found(
    (
      await tx
        .update(maintenanceOrders)
        .set(fields)
        .where(eq(maintenanceOrders.id, id))
        .returning(orderColumns)
    )[0],
    'maintenance_order',
  );

const assertIn = (order: OrderRow, statuses: OrderRow['status'][]) => {
  if (!statuses.includes(order.status)) {
    throw fail('WRONG_STATUS', `Maintenance ${order.number} is ${order.status.replace('_', ' ')}`, {
      status: order.status,
    });
  }
};

const audit = (
  tx: Tx,
  member: PluginMember,
  entry: {
    order: OrderRow;
    action: `pms.maintenance.${string}`;
    changes?: Record<string, unknown>;
  },
) =>
  recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: entry.action,
    targetType: 'maintenance_order',
    targetId: entry.order.id,
    targetLabel: entry.order.number,
    changes: entry.changes,
  });

const create = callsCore(PERMISSIONS.maintenanceManage)
  .use(inProperty())
  .route({
    summary:
      'Create a maintenance order; planned days are YYYY-MM-DD and outOfOrder blocks the room for them',
  })
  .input(OrderInput)
  .output(Order)
  .handler(async ({ input, context: { member } }) => {
    const assignee = await assigneeOf(member.orgId, input.assigneeId, 'maintenance');

    return withOrg(member.orgId, (tx) => createOrder(tx, member, input, assignee));
  });

const update = callsCore(PERMISSIONS.maintenanceManage)
  .use(ofRecord('maintenanceOrder'))
  .route({
    summary:
      'Edit an open or in-progress maintenance order; new planned days move its room block, notifies a new assignee',
  })
  .input(
    OrderInput.omit({ propertyId: true, roomId: true, outOfOrder: true })
      .partial()
      .extend({ id: Id })
      .extend(Within.shape)
      .refine(changesSomething('id', 'propertyId'), NOTHING_TO_CHANGE),
  )
  .output(Order)
  .handler(async ({ input: { id, propertyId: _property, ...fields }, context: { member } }) => {
    const assignee = await assigneeOf(member.orgId, fields.assigneeId, 'maintenance');

    return withOrg(member.orgId, async (tx) => {
      const before = await lockOrder(tx, id);

      assertIn(before, ['open', 'in_progress']);
      assertPlanned({ ...before, ...fields });
      await assertAssignable(tx, assignee, before.propertyId);

      const order = await save(tx, id, fields);

      const moved =
        order.plannedStart !== before.plannedStart || order.plannedEnd !== before.plannedEnd;

      // The room's block follows the plan: new days, new block.
      if (order.outOfOrder && moved) {
        await releaseBlocksOf(tx, member, order.id);
        await blockFor(tx, member, order);
      }

      if (order.assigneeId && order.assigneeId !== before.assigneeId) {
        await publishEvent(tx, {
          orgId: member.orgId,
          propertyId: order.propertyId,
          type: 'pms.maintenance.order_assigned',
          entityType: 'maintenance_order',
          entityId: order.id,
          payload: {
            orderId: order.id,
            number: order.number,
            propertyId: order.propertyId,
            roomId: order.roomId,
            priority: order.priority,
            assigneeId: order.assigneeId,
          },
          summary: summary('Maintenance {{number}} assigned', { number: order.number }),
          actorUserId: member.userId,
        });
      }

      return order;
    });
  });

const setOutOfOrder = writes(PERMISSIONS.maintenanceManage)
  .use(ofRecord('maintenanceOrder'))
  .route({ summary: "Take an order's room off sale for the planned days, or give it back" })
  .input(Within.extend({ id: Id, outOfOrder: z.boolean() }))
  .output(Order)
  .handler(async ({ input, context: { tx, member } }) => {
    const order = await lockOrder(tx, input.id);

    // A finished repair can only give the room back, never take it again.
    assertIn(
      order,
      input.outOfOrder ? ['open', 'in_progress'] : ['open', 'in_progress', 'completed'],
    );

    if (order.outOfOrder === input.outOfOrder) return order;

    if (input.outOfOrder) await blockFor(tx, member, order);
    else await releaseBlocksOf(tx, member, order.id);

    return save(tx, order.id, { outOfOrder: input.outOfOrder });
  });

const start = writes(PERMISSIONS.maintenanceWork)
  .use(ofRecord('maintenanceOrder'))
  .route({ summary: 'Start an open maintenance order and assign it to the signed-in member' })
  .input(Within.extend({ id: Id }))
  .output(Order)
  .handler(async ({ input, context: { tx, member } }) => {
    const order = await lockOrder(tx, input.id);

    assertIn(order, ['open']);

    return save(tx, order.id, {
      status: 'in_progress',
      startedAt: new Date(),
      // Whoever does the repair is on the order, whoever it was given to.
      assigneeId: member.userId,
    });
  });

const complete = writes(PERMISSIONS.maintenanceWork)
  .use(ofRecord('maintenanceOrder'))
  .route({
    summary:
      'Mark a maintenance order completed with its resolution and cost in minor units; the room stays blocked',
  })
  .input(
    Within.extend({
      id: Id,
      resolution: Text.default(''),
      costAmount: Money.nullable().default(null),
      costReference: Short.default(''),
    }),
  )
  .output(Order)
  .handler(async ({ input: { id, propertyId: _property, ...result }, context: { tx, member } }) => {
    const order = await lockOrder(tx, id);

    assertIn(order, ['open', 'in_progress']);

    const done = await save(tx, id, {
      ...result,
      status: 'completed',
      completedAt: new Date(),
      assigneeId: member.userId,
    });

    await publishEvent(tx, {
      orgId: member.orgId,
      propertyId: done.propertyId,
      type: 'pms.maintenance.order_completed',
      entityType: 'maintenance_order',
      entityId: done.id,
      payload: {
        orderId: done.id,
        number: done.number,
        propertyId: done.propertyId,
        roomId: done.roomId,
        category: done.category,
        outOfOrder: done.outOfOrder,
        costAmount: done.costAmount,
        costReference: done.costReference,
        completedAt: done.completedAt?.toISOString() ?? null,
      },
      summary: summary('Maintenance {{number}} completed', { number: done.number }),
      actorUserId: member.userId,
    });

    return done;
  });

const close = writes(PERMISSIONS.maintenanceClose)
  .use(ofRecord('maintenanceOrder'))
  .route({ summary: 'Close a completed maintenance order and free its room for sale' })
  .input(Within.extend({ id: Id }))
  .output(Order)
  .handler(async ({ input, context: { tx, member } }) => {
    const order = await lockOrder(tx, input.id);

    assertIn(order, ['completed']);
    await releaseBlocksOf(tx, member, order.id);
    await audit(tx, member, { order, action: 'pms.maintenance.order_closed' });

    return save(tx, order.id, { status: 'closed', closedAt: new Date(), outOfOrder: false });
  });

const cancel = writes(PERMISSIONS.maintenanceManage)
  .use(ofRecord('maintenanceOrder'))
  .route({
    summary:
      'Cancel an open or in-progress maintenance order with a reason and free its room for sale',
  })
  .input(Within.extend({ id: Id, reason: Short.default('') }))
  .output(Order)
  .handler(async ({ input, context: { tx, member } }) => {
    const order = await lockOrder(tx, input.id);

    assertIn(order, ['open', 'in_progress']);
    await releaseBlocksOf(tx, member, order.id);
    await audit(tx, member, {
      order,
      action: 'pms.maintenance.order_cancelled',
      changes: { reason: input.reason },
    });

    return save(tx, order.id, { status: 'cancelled', closedAt: new Date(), outOfOrder: false });
  });

export const maintenanceProcedures = {
  get,
  list,
  create,
  update,
  setOutOfOrder,
  start,
  complete,
  close,
  cancel,
};
