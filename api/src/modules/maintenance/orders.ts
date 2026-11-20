import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type FilterFields, Narrow, narrowed } from '../listFilter.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { maintenanceOrders, ORDER_STATUSES } from '#/db/schema/operations.ts';
import { properties, rooms } from '#/db/schema/property.ts';
import { reads, writes } from '#/orpc.ts';
import { releaseBlocksOf } from '../rooms/blocks.ts';
import {
  changesSomething,
  Id,
  Money,
  NOTHING_TO_CHANGE,
  Page,
  pageOf,
  Short,
  Text,
} from '../shared.ts';
import {
  assertPlanned,
  blockFor,
  createOrder,
  lockOrder,
  Order,
  orderColumns,
  OrderInput,
  type OrderRow,
} from './model.ts';
import { fail, found } from '#/errors.ts';

const Listed = Order.extend({ roomNumber: z.string().nullable(), propertyName: z.string() });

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

const FILTER: FilterFields = {
  'subject.number': { expr: maintenanceOrders.number, type: 'text' },
  'subject.description': { expr: maintenanceOrders.description, type: 'text' },
  'subject.roomNumber': { expr: rooms.number, type: 'text' },
  'subject.propertyId': { expr: maintenanceOrders.propertyId, type: 'select' },
  'subject.category': { expr: maintenanceOrders.category, type: 'select' },
  'subject.status': { expr: maintenanceOrders.status, type: 'select' },
  'subject.priority': { expr: maintenanceOrders.priority, type: 'select' },
  'subject.assigneeId': { expr: maintenanceOrders.assigneeId, type: 'member' },
  'subject.outOfOrder': { expr: maintenanceOrders.outOfOrder, type: 'boolean' },
  'subject.plannedStart': { expr: maintenanceOrders.plannedStart, type: 'date' },
  'subject.createdAt': { expr: maintenanceOrders.createdAt, type: 'date' },
};

const selectListed = (tx: Tx) =>
  tx
    .select({ ...orderColumns, roomNumber: rooms.number, propertyName: properties.name })
    .from(maintenanceOrders)
    .innerJoin(properties, eq(properties.id, maintenanceOrders.propertyId))
    .leftJoin(rooms, eq(rooms.id, maintenanceOrders.roomId));

const get = reads(PERMISSIONS.maintenanceView)
  .input(z.object({ id: Id }))
  .output(Listed)
  .handler(async ({ input, context: { tx } }) =>
    found(
      (await selectListed(tx).where(eq(maintenanceOrders.id, input.id)))[0],
      'maintenance_order',
    ),
  );

const list = reads(PERMISSIONS.maintenanceView)
  .input(
    Page.extend(Narrow.shape).extend({
      propertyId: Id.optional(),
      statuses: z.array(z.enum(ORDER_STATUSES)).max(5).optional(),
      roomId: Id.optional(),
      assigneeId: Id.optional(),
    }),
  )
  .output(z.object({ items: z.array(Listed), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const rows = await selectListed(tx)
      .where(
        and(
          input.propertyId ? eq(maintenanceOrders.propertyId, input.propertyId) : undefined,
          narrowed(input, {
            fields: FILTER,
            search: [maintenanceOrders.number, maintenanceOrders.description, rooms.number],
            userId: member.userId,
          }),
          input.statuses?.length ? inArray(maintenanceOrders.status, input.statuses) : undefined,
          input.roomId ? eq(maintenanceOrders.roomId, input.roomId) : undefined,
          input.assigneeId ? eq(maintenanceOrders.assigneeId, input.assigneeId) : undefined,
          input.cursor
            ? sql`(${maintenanceOrders.createdAt}, ${maintenanceOrders.id}) < (select o.created_at, o.id from pms_maintenance_orders o where o.id = ${input.cursor})`
            : undefined,
        ),
      )
      .orderBy(desc(maintenanceOrders.createdAt), desc(maintenanceOrders.id))
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

const create = writes(PERMISSIONS.maintenanceManage)
  .input(OrderInput)
  .output(Order)
  .handler(async ({ input, context: { tx, member } }) => createOrder(tx, member, input));

const update = writes(PERMISSIONS.maintenanceManage)
  .input(
    OrderInput.omit({ propertyId: true, roomId: true, outOfOrder: true })
      .partial()
      .extend({ id: Id })
      .refine(changesSomething('id'), NOTHING_TO_CHANGE),
  )
  .output(Order)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const before = await lockOrder(tx, id);

    assertIn(before, ['open', 'in_progress']);
    assertPlanned({ ...before, ...fields });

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
        summary: `Maintenance ${order.number} assigned`,
        actorUserId: member.userId,
      });
    }

    return order;
  });

const setOutOfOrder = writes(PERMISSIONS.maintenanceManage)
  .input(z.object({ id: Id, outOfOrder: z.boolean() }))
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
  .input(z.object({ id: Id }))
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
  .input(
    z.object({
      id: Id,
      resolution: Text.default(''),
      costAmount: Money.nullable().default(null),
      costReference: Short.default(''),
    }),
  )
  .output(Order)
  .handler(async ({ input: { id, ...result }, context: { tx, member } }) => {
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
      summary: `Maintenance ${done.number} completed`,
      actorUserId: member.userId,
    });

    return done;
  });

const close = writes(PERMISSIONS.maintenanceClose)
  .input(z.object({ id: Id }))
  .output(Order)
  .handler(async ({ input, context: { tx, member } }) => {
    const order = await lockOrder(tx, input.id);

    assertIn(order, ['completed']);
    await releaseBlocksOf(tx, member, order.id);
    await audit(tx, member, { order, action: 'pms.maintenance.order_closed' });

    return save(tx, order.id, { status: 'closed', closedAt: new Date(), outOfOrder: false });
  });

const cancel = writes(PERMISSIONS.maintenanceManage)
  .input(z.object({ id: Id, reason: Short.default('') }))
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
