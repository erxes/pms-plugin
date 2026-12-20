import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { customers } from '#/db/schema/customers.ts';
import { folioItems } from '#/db/schema/folios.ts';
import { properties, rooms } from '#/db/schema/property.ts';
import { outlets } from '#/db/schema/restaurant.ts';
import { reservationGuests, reservations } from '#/db/schema/reservations.ts';
import {
  OPEN_ORDER_STATUSES,
  SERVICE_ORDER_STATUSES,
  serviceOrders,
} from '#/db/schema/services.ts';
import { randomUUID } from 'node:crypto';
import { callsCore, reads, writes } from '#/orpc.ts';
import { touchDoc } from '#/modules/stock/documents.ts';
import { takeFirst } from '#/modules/stock/take.ts';
import { postCharge } from '#/modules/folios/procedures/charges.ts';
import { folioOfReservation, SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { Id, Short } from '#/lib/validation.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import {
  acceptOrder,
  assertIn,
  summaryOf,
  loadService,
  lockOrder,
  orderColumns,
  saveOrder,
  ServiceOrder,
} from '../models/model.ts';
import {
  cancelOrder,
  eventOf,
  OrderFields,
  placeOrder,
  serviceOrderDoc,
  serviceSellsGoods,
} from '../services/place.ts';
import { inHouse } from '../queries/stays.ts';
import { fail, found } from '#/lib/errors.ts';
import { propertyOfRecord } from '#/modules/access/records.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';

/**
 * An order with the stay it is for: where, whose and which room, its price's currency and,
 * once done, what its folio line charged (tax on top where the property adds it).
 */
const Listed = ServiceOrder.extend({
  propertyName: z.string(),
  timezone: z.string(),
  reservationNumber: z.string(),
  roomNumber: z.string().nullable(),
  kitchenOutletName: z.string().nullable(),
  guestName: z.string().nullable(),
  currency: z.string(),
  chargedAmount: z.int().nullable(),
});

const selectListed = (tx: Tx) =>
  tx
    .select({
      ...orderColumns,
      propertyName: properties.name,
      timezone: properties.timezone,
      reservationNumber: reservations.number,
      roomNumber: rooms.number,
      kitchenOutletName: outlets.name,
      guestName: customers.name,
      currency: reservations.currency,
      chargedAmount: folioItems.amount,
    })
    .from(serviceOrders)
    .innerJoin(properties, eq(properties.id, serviceOrders.propertyId))
    .innerJoin(reservations, eq(reservations.id, serviceOrders.reservationId))
    .leftJoin(rooms, eq(rooms.id, reservations.roomId))
    .leftJoin(outlets, eq(outlets.id, serviceOrders.kitchenOutletId))
    // A charge voided on the folio is no longer what the order charged.
    .leftJoin(
      folioItems,
      and(eq(folioItems.id, serviceOrders.folioItemId), isNull(folioItems.voidedAt)),
    )
    .leftJoin(
      reservationGuests,
      and(
        eq(reservationGuests.reservationId, reservations.id),
        eq(reservationGuests.isPrimary, true),
      ),
    )
    .leftJoin(customers, eq(customers.customerId, reservationGuests.customerId));

const FILTER: FilterFields = {
  'subject.name': { expr: serviceOrders.name, type: 'text' },
  'subject.status': { expr: serviceOrders.status, type: 'select' },
  'subject.channel': { expr: serviceOrders.channel, type: 'select' },
  'subject.assigneeId': { expr: serviceOrders.assigneeId, type: 'member' },
  'subject.roomNumber': { expr: rooms.number, type: 'text' },
  'subject.wantedAt': { expr: serviceOrders.wantedAt, type: 'date' },
  'subject.createdAt': { expr: serviceOrders.createdAt, type: 'date' },
};

const get = reads(PERMISSIONS.serviceView)
  .use(ofRecord('serviceOrder'))
  .route({
    summary:
      'Get one service order by id with its stay, room, guest, currency and charged amount in minor units',
  })
  .input(Within.extend({ id: Id }))
  .output(Listed)
  .handler(async ({ input, context: { tx } }) =>
    found((await selectListed(tx).where(eq(serviceOrders.id, input.id)))[0], 'service_order'),
  );

const list = reads(PERMISSIONS.serviceView)
  .use(inProperty())
  .route({
    summary:
      'List a property’s service orders, newest first; filter by reservation, service, statuses or search',
  })
  .input(
    Page.extend(Narrow.shape).extend({
      propertyId: Id,
      reservationId: Id.optional(),
      serviceId: Id.optional(),
      statuses: z
        .array(z.enum(SERVICE_ORDER_STATUSES))
        .max(SERVICE_ORDER_STATUSES.length)
        .optional(),
    }),
  )
  .output(pageOutput(Listed))
  .handler(async ({ input, context: { tx, member } }) => {
    const query = selectListed(tx).where(
      and(
        eq(serviceOrders.propertyId, input.propertyId),
        input.reservationId ? eq(serviceOrders.reservationId, input.reservationId) : undefined,
        input.serviceId ? eq(serviceOrders.serviceId, input.serviceId) : undefined,
        input.statuses?.length ? inArray(serviceOrders.status, input.statuses) : undefined,
        narrowed(input, {
          fields: FILTER,
          search: [serviceOrders.name, reservations.number, rooms.number, customers.name],
          userId: member.userId,
        }),
        input.cursor
          ? sql`(${serviceOrders.createdAt}, ${serviceOrders.id}) < (select o.created_at, o.id from pms_service_orders o where o.id = ${input.cursor})`
          : undefined,
      ),
    );

    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(serviceOrders.createdAt), desc(serviceOrders.id))
      .limit(input.limit + 1);

    return { ...pageOf(rows, input.limit), ...total };
  });

const create = callsCore(PERMISSIONS.serviceWork)
  .use(ofRecord('reservation', 'reservationId'))
  .route({
    summary:
      'Order a menu service for a checked-in stay at its menu price; wantedAt is ISO date-time in opening hours. Goods are held at its kitchen outlet in erxes: NO_STOCK when it has too few',
  })
  .input(OrderFields.extend({ reservationId: Id }).extend(Within.shape))
  .output(ServiceOrder)
  .handler(async ({ input: { propertyId: _property, ...input }, context }) => {
    const { member, property } = context;
    const id = randomUUID();

    return takeFirst(member.orgId, serviceOrderDoc(id), {
      at: 'counter',
      goods: (tx) => serviceSellsGoods(tx, input.serviceId),
      change: async (tx) => {
        const menu = await propertyOfRecord(tx, 'service', input.serviceId);

        // The desk names another property's line plainly; a guest's app only finds its own menu.
        if (menu !== undefined && menu !== property.id) {
          throw fail('WRONG_PROPERTY', 'That service is on another property’s menu', {
            field: 'serviceId',
          });
        }

        return placeOrder(tx, member, { ...input, id, channel: 'desk' });
      },
    });
  });

const accept = writes(PERMISSIONS.serviceWork)
  .use(ofRecord('serviceOrder'))
  .route({ summary: 'Accept a requested service order and assign it to the signed-in member' })
  .input(Within.extend({ id: Id }))
  .output(ServiceOrder)
  .handler(async ({ input, context: { tx, member } }) =>
    acceptOrder(tx, await lockOrder(tx, input.id), member.userId),
  );

/** Marks an order done and charges its folio, once: the charge's source is the order. */
const complete = writes(PERMISSIONS.serviceWork)
  .use(ofRecord('serviceOrder'))
  .route({ summary: "Mark a service order done and charge it to the stay's folio" })
  .input(Within.extend({ id: Id }))
  .output(ServiceOrder)
  .handler(async ({ input, context: { tx, member } }) => {
    const order = await lockOrder(tx, input.id);

    assertIn(order, order.kitchenOutletId ? ['ready'] : ['requested', 'accepted']);

    const folio = await folioOfReservation(tx, order.reservationId);
    const { productId } = await loadService(tx, order.serviceId);

    const item = await postCharge(
      tx,
      member,
      {
        folioId: folio.id,
        kind: 'service',
        productId,
        description: order.name,
        quantity: order.quantity,
        sourceType: SYSTEM_SOURCES.serviceOrder,
        sourceId: order.id,
        // Its goods leave stock with the order's own document.
        stockOutletId: null,
        priceIn: () => order.unitPrice,
      },
      'service',
    );

    const done = await saveOrder(tx, order.id, {
      status: 'done',
      doneAt: new Date(),
      folioItemId: item.id,
    });

    // The goods it held left the shelf.
    await touchDoc(tx, serviceOrderDoc(order.id));

    const { facts, ...event } = await eventOf(tx, member, done);

    await publishEvent(tx, {
      ...event,
      type: 'pms.service.done',
      payload: { ...facts, amount: item.amount, doneAt: done.doneAt?.toISOString() ?? null },
      summary: summaryOf(done),
    });

    return done;
  });

const cancel = writes(PERMISSIONS.serviceWork)
  .use(ofRecord('serviceOrder'))
  .route({
    summary: 'Cancel an open service order with a reason; nothing is charged',
  })
  .input(Within.extend({ id: Id, reason: Short.default('') }))
  .output(ServiceOrder)
  .handler(async ({ input, context: { tx, member } }) => {
    const order = await lockOrder(tx, input.id);

    assertIn(order, OPEN_ORDER_STATUSES);

    return cancelOrder(tx, member, order, input.reason, 'desk');
  });

export const serviceOrderProcedures = { list, get, inHouse, create, accept, complete, cancel };
