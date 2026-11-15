import type { PluginMember } from '@erxes/plugin-sdk';
import { eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { recordHistory } from '#/db/outbox.ts';
import { maintenanceOrders, ORDER_CATEGORIES, PRIORITIES } from '#/db/schema/operations.ts';
import { addDays } from '#/lib/dates.ts';
import { blockRoom } from '../rooms/blocks.ts';
import { loadRoom } from '../rooms/status.ts';
import { nextNumber } from '../settings/settings.ts';
import { Day, found, Id, invalid, Short, Text } from '../shared.ts';

const { orgId, ...columns } = getTableColumns(maintenanceOrders);

export const orderColumns = columns;

export type OrderRow = Omit<typeof maintenanceOrders.$inferSelect, 'orgId'>;

export const Order = createSelectSchema(maintenanceOrders).omit({ orgId: true });

export const OrderInput = z.object({
  propertyId: Id,
  roomId: Id.nullable().default(null),
  asset: Short.default(''),
  category: z.enum(ORDER_CATEGORIES).default('other'),
  description: Text.min(1),
  priority: z.enum(PRIORITIES).default('normal'),
  assigneeId: Id.nullable().default(null),
  plannedStart: Day.nullable().default(null),
  plannedEnd: Day.nullable().default(null),
  outOfOrder: z.boolean().default(false),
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
    'No such maintenance order',
  );

export const blockFor = async (tx: Tx, member: PluginMember, order: OrderRow) => {
  if (!order.roomId) throw invalid('Only a room can be out of order');

  await blockRoom(tx, member, {
    roomId: order.roomId,
    kind: 'out_of_order',
    fromDate: order.plannedStart ?? undefined,
    toDate: order.plannedEnd ? addDays(order.plannedEnd, 1) : null,
    reason: `${order.number}: ${order.description.slice(0, 150)}`,
    maintenanceOrderId: order.id,
  });
};

export const createOrder = async (
  tx: Tx,
  member: PluginMember,
  request: OrderInput & { housekeepingTaskId?: string | null },
) => {
  if (request.plannedStart && request.plannedEnd && request.plannedEnd < request.plannedStart) {
    throw invalid('The repair must end on or after the day it starts');
  }

  const room = request.roomId ? await loadRoom(tx, request.roomId) : null;

  if (room && room.propertyId !== request.propertyId) {
    throw invalid('That room is in another property');
  }

  const [saved] = await tx
    .insert(maintenanceOrders)
    .values({
      ...request,
      orgId: member.orgId,
      number: await nextNumber(tx, member.orgId, 'maintenance'),
      createdBy: member.userId,
    })
    .returning(columns);

  const order = found(saved, 'The maintenance order was not saved');

  if (order.outOfOrder) await blockFor(tx, member, order);

  await recordHistory(tx, [
    {
      orgId: member.orgId,
      entityType: 'maintenance_order',
      entityId: order.id,
      type: 'pms.maintenance.order_created',
      summary: `Maintenance ${order.number} opened`,
      createdBy: member.userId,
    },
    ...(room
      ? [
          {
            orgId: member.orgId,
            entityType: 'room' as const,
            entityId: room.id,
            type: 'pms.maintenance.order_created',
            summary: `Maintenance ${order.number}: ${order.description.slice(0, 150)}`,
            createdBy: member.userId,
          },
        ]
      : []),
  ]);

  return order;
};
