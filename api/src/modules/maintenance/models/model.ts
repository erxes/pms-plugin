import type { PluginMember } from '@erxes/plugin-sdk';
import { eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { maintenanceOrders, ORDER_CATEGORIES, PRIORITIES } from '#/db/schema/operations.ts';
import { addDays } from '#/lib/dates.ts';
import { lockRoomType } from '#/modules/inventory/availability.ts';
import { blockRoom } from '#/modules/rooms/procedures/blocks.ts';
import { loadRoom } from '#/modules/rooms/services/status.ts';
import { nextNumber } from '#/modules/settings/procedures/settings.ts';
import { Day, Id, Short, Text } from '#/lib/validation.ts';
import { fail, found } from '#/lib/errors.ts';
import { type Assignee, assertAssignable } from '#/modules/access/services/access.ts';
import { summary } from '#/manifest/summaries.ts';

const { orgId, ...columns } = getTableColumns(maintenanceOrders);

export const orderColumns = columns;

export type OrderRow = Omit<typeof maintenanceOrders.$inferSelect, 'orgId'>;

export const Order = createSelectSchema(maintenanceOrders).omit({ orgId: true });

export const OrderInput = z.object({
  propertyId: Id,
  roomId: Id.nullable().optional(),
  asset: Short.optional(),
  category: z.enum(ORDER_CATEGORIES).optional(),
  description: Text.min(1),
  priority: z.enum(PRIORITIES).optional(),
  assigneeId: Id.nullable().optional(),
  plannedStart: Day.nullable().optional(),
  plannedEnd: Day.nullable().optional(),
  outOfOrder: z.boolean().optional(),
});

export type OrderInput = z.infer<typeof OrderInput>;

export const lockOrder = async (tx: Tx, id: string) =>
  found(
    (
      await tx
        .select(columns)
        .from(maintenanceOrders)
        .where(eq(maintenanceOrders.id, id))
        .for('update')
    )[0],
    'maintenance_order',
  );

export const blockFor = async (tx: Tx, member: PluginMember, order: OrderRow) => {
  if (!order.roomId) throw fail('ROOM_ONLY', 'Only a room can be out of order');

  await blockRoom(tx, member, {
    roomId: order.roomId,
    kind: 'out_of_order',
    fromDate: order.plannedStart ?? undefined,
    toDate: order.plannedEnd ? addDays(order.plannedEnd, 1) : null,
    reason: `${order.number}: ${order.description.slice(0, 150)}`,
    maintenanceOrderId: order.id,
  });
};

export const assertPlanned = (order: Pick<OrderInput, 'plannedStart' | 'plannedEnd'>) => {
  if (order.plannedStart && order.plannedEnd && order.plannedEnd < order.plannedStart) {
    throw fail('ENDS_BEFORE_START', 'The repair must end on or after the day it starts');
  }
};

export const createOrder = async (
  tx: Tx,
  member: PluginMember,
  request: OrderInput & { housekeepingTaskId?: string | null },
  assignee: Assignee | null,
) => {
  assertPlanned(request);

  const room = request.roomId ? await loadRoom(tx, request.roomId) : null;

  if (room && room.propertyId !== request.propertyId) {
    throw fail('WRONG_PROPERTY', 'That room is in another property', { field: 'roomId' });
  }

  await assertAssignable(tx, assignee, request.propertyId);

  // The room type first, the counter after, as a booking takes them: the other order deadlocks.
  if (room && request.outOfOrder) await lockRoomType(tx, room.roomTypeId);

  const [saved] = await tx
    .insert(maintenanceOrders)
    .values({
      ...request,
      orgId: member.orgId,
      number: await nextNumber(tx, request.propertyId, 'maintenance'),
      createdBy: member.userId,
    })
    .returning(columns);

  const order = found(saved, 'maintenance_order');

  if (order.outOfOrder) await blockFor(tx, member, order);

  await publishEvent(tx, {
    orgId: member.orgId,
    propertyId: order.propertyId,
    type: 'pms.maintenance.order_created',
    entityType: 'maintenance_order',
    entityId: order.id,
    payload: {
      orderId: order.id,
      number: order.number,
      propertyId: order.propertyId,
      roomId: order.roomId,
      roomNumber: room?.number ?? null,
      category: order.category,
      priority: order.priority,
      outOfOrder: order.outOfOrder,
      assigneeId: order.assigneeId,
    },
    summary: summary('Maintenance {{number}}: {{description}}', {
      number: order.number,
      description: order.description.slice(0, 150),
    }),
    actorUserId: member.userId,
  });

  return order;
};
