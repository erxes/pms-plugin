import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { rooms } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { serviceOrders } from '#/db/schema/services.ts';
import { Id } from '#/lib/validation.ts';
import { inOutlet, ofRecord, Within } from '#/modules/access/scope.ts';
import {
  acceptOrder,
  assertIn,
  lockOrder,
  openOrderStatus,
  saveOrder,
  ServiceOrder,
} from '#/modules/services/models/model.ts';
import { reads, writes } from '#/orpc.ts';

/** What the cook needs to prepare a room order, including its current delivery room. */
const RoomOrder = ServiceOrder.pick({
  id: true,
  name: true,
  quantity: true,
  note: true,
  status: true,
  wantedAt: true,
  createdAt: true,
}).extend({ roomNumber: z.string().nullable(), reservationNumber: z.string() });

const roomOrders = reads(PERMISSIONS.kitchenWork)
  .use(ofRecord('outlet', 'outletId'))
  .use(inOutlet('outlet', 'outletId'))
  .route({ summary: 'List outstanding room service for an outlet, oldest first' })
  .input(Within.extend({ outletId: Id }))
  .output(z.array(RoomOrder))
  .handler(({ input, context: { tx } }) =>
    tx
      .select({
        id: serviceOrders.id,
        name: serviceOrders.name,
        quantity: serviceOrders.quantity,
        note: serviceOrders.note,
        status: serviceOrders.status,
        wantedAt: serviceOrders.wantedAt,
        createdAt: serviceOrders.createdAt,
        roomNumber: rooms.number,
        reservationNumber: reservations.number,
      })
      .from(serviceOrders)
      .innerJoin(reservations, eq(reservations.id, serviceOrders.reservationId))
      .leftJoin(rooms, eq(rooms.id, reservations.roomId))
      .where(and(eq(serviceOrders.kitchenOutletId, input.outletId), openOrderStatus()))
      .orderBy(asc(serviceOrders.createdAt), asc(serviceOrders.id))
      .limit(500),
  );

const markRoomOrder = writes(PERMISSIONS.kitchenWork)
  .use(ofRecord('outlet', 'outletId'))
  .use(inOutlet('outlet', 'outletId'))
  .route({ summary: 'Start cooking a room order or mark it ready for delivery' })
  .input(Within.extend({ outletId: Id, id: Id, status: z.enum(['accepted', 'ready']) }))
  .output(RoomOrder.pick({ id: true, status: true }))
  .handler(async ({ input, context: { tx, member } }) => {
    const order = await lockOrder(tx, input.id, eq(serviceOrders.kitchenOutletId, input.outletId));

    if (order.status === input.status) return order;

    if (input.status === 'accepted') return acceptOrder(tx, order, member.userId);

    assertIn(order, ['accepted']);

    return saveOrder(tx, order.id, { status: 'ready', readyAt: new Date() });
  });

export const roomOrderProcedures = { roomOrders, markRoomOrder };
