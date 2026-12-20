import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { SERVICE_ORDER_STATUSES, serviceOrders, services } from '#/db/schema/services.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import {
  assertIn,
  lockOrder,
  orderColumns,
  type OrderRow,
  Service,
  selectServices,
} from '#/modules/services/models/model.ts';
import { servicePrices } from '#/modules/services/services/price.ts';
import {
  cancelOrder,
  OrderFields,
  placeOrder,
  serviceOrderDoc,
  serviceSellsGoods,
} from '#/modules/services/services/place.ts';
import { takeFirst } from '#/modules/stock/take.ts';
import { inLanguage, InLanguage, languageOf } from '#/lib/translations.ts';
import { Id, IdempotencyKey, Short } from '#/lib/validation.ts';
import { ByNumber, ownReservation } from '../rules/own.ts';
import { guest, guestCallsCore } from '../middleware/site.ts';

/** How to read a price: its currency, and whether the property's tax is in it or comes on top. */
const Pricing = z.object({
  currency: z.string(),
  taxPercent: z.number(),
  taxIncluded: z.boolean(),
});

type Pricing = z.infer<typeof Pricing>;

const pricingOf = async (
  tx: Tx,
  reservation: { propertyId: string; currency: string },
): Promise<Pricing> => {
  const { taxPercent, taxIncluded } = await rulesFor(
    tx,
    await loadProperty(tx, reservation.propertyId),
  );

  return { currency: reservation.currency, taxPercent, taxIncluded };
};

const MenuLine = Service.pick({
  id: true,
  name: true,
  description: true,
  price: true,
  opensAt: true,
  closesAt: true,
  timezone: true,
  durationMinutes: true,
}).extend({
  weeklyHours: Service.shape.weeklyHours.unwrap().optional(),
  ...Pricing.shape,
});

const GuestOrder = z.object({
  id: z.string(),
  service: z.string(),
  quantity: z.int(),
  unitPrice: z.int(),
  ...Pricing.shape,
  wantedAt: z.iso.datetime().nullable(),
  durationMinutes: z.int().nullable(),
  note: z.string(),
  status: z.enum(SERVICE_ORDER_STATUSES),
  createdAt: z.iso.datetime(),
});

const shown = (order: OrderRow, pricing: Pricing): z.infer<typeof GuestOrder> => ({
  id: order.id,
  service: order.name,
  quantity: order.quantity,
  unitPrice: order.unitPrice,
  ...pricing,
  wantedAt: order.wantedAt?.toISOString() ?? null,
  durationMinutes: order.durationMinutes,
  note: order.note,
  status: order.status,
  createdAt: order.createdAt.toISOString(),
});

const menu = guest()
  .route({
    method: 'GET',
    path: '/me/reservations/{number}/services',
    tags: ['Customer'],
    summary: 'List the services (room service, extras) a guest can order during their stay',
  })
  .input(
    ByNumber.extend({
      ...InLanguage.shape,
      quantity: z.coerce.number().int().min(1).max(99).default(1),
    }),
  )
  .output(z.array(MenuLine))
  .handler(async ({ input, context: { tx, customer, propertyId } }) => {
    const reservation = await ownReservation(tx, customer, propertyId, input.number, false);

    const pricing = await pricingOf(tx, reservation);

    const lines = await selectServices(tx)
      .where(and(eq(services.propertyId, reservation.propertyId), eq(services.active, true)))
      .orderBy(asc(services.name), asc(services.id));

    const priceOf = await servicePrices(tx, reservation.propertyId);
    const language = languageOf(input.lang);

    return lines.map((line) => {
      const { id, name, description, opensAt, closesAt, weeklyHours, durationMinutes, timezone } =
        inLanguage(line, language);

      return {
        id,
        name,
        description,
        price: priceOf(line, input.quantity),
        opensAt,
        timezone,
        closesAt,
        ...(weeklyHours ? { weeklyHours } : {}),
        durationMinutes,
        ...pricing,
      };
    });
  });

const orders = guest()
  .route({
    method: 'GET',
    path: '/me/reservations/{number}/orders',
    tags: ['Customer'],
    summary: "List the service orders of the signed-in guest's booking",
  })
  .input(ByNumber.extend(InLanguage.shape))
  .output(z.array(GuestOrder))
  .handler(async ({ input, context: { tx, customer, propertyId } }) => {
    const reservation = await ownReservation(tx, customer, propertyId, input.number, false);
    const pricing = await pricingOf(tx, reservation);

    const rows = await tx
      .select(orderColumns)
      .from(serviceOrders)
      .where(eq(serviceOrders.reservationId, reservation.id))
      .orderBy(desc(serviceOrders.createdAt), desc(serviceOrders.id))
      .limit(100);

    const language = languageOf(input.lang);

    const translated = language
      ? await tx
          .select({ id: services.id, translations: services.translations })
          .from(services)
          .where(inArray(services.id, [...new Set(rows.map((row) => row.serviceId))]))
      : [];

    const textsOf = new Map(translated.map((line) => [line.id, line.translations]));

    return rows.map((row) =>
      shown(
        inLanguage({ ...row, translations: textsOf.get(row.serviceId) ?? {} }, language),
        pricing,
      ),
    );
  });

const order = guestCallsCore()
  .route({
    method: 'POST',
    path: '/me/reservations/{number}/orders',
    tags: ['Customer'],
    summary: "Order services (room service, extras) for the signed-in guest's stay",
  })
  // A guest asks for the menu's own duration: only the desk overrides it.
  .input(
    ByNumber.extend(OrderFields.omit({ durationMinutes: true }).shape).extend({
      idempotencyKey: IdempotencyKey,
    }),
  )
  .output(GuestOrder)
  .handler(({ input: { number, ...request }, context: { customer, member, propertyId } }) => {
    const id = randomUUID();

    // Goods are held at the service's outlet first: one it has too few of is NO_STOCK.
    return takeFirst(member.orgId, serviceOrderDoc(id), {
      at: 'online',
      goods: (tx) => serviceSellsGoods(tx, request.serviceId),
      change: async (tx) => {
        const reservation = await ownReservation(tx, customer, propertyId, number);

        const placed = await placeOrder(tx, member, {
          ...request,
          id,
          reservationId: reservation.id,
          channel: 'guest',
        });

        return shown(placed, await pricingOf(tx, reservation));
      },
    });
  });

/** A guest takes back an order staff have not taken on yet; after that, they ask the hotel. */
const cancelOne = guest(undefined, true)
  .route({
    method: 'POST',
    path: '/me/reservations/{number}/orders/{id}/cancel',
    summary: 'Cancel a service order staff have not started yet',
    tags: ['Customer'],
  })
  .input(ByNumber.extend({ id: Id, reason: Short.default('') }))
  .output(GuestOrder)
  .handler(async ({ input, context: { tx, customer, member, propertyId } }) => {
    const reservation = await ownReservation(tx, customer, propertyId, input.number);

    const mine = await lockOrder(tx, input.id, eq(serviceOrders.reservationId, reservation.id));

    assertIn(mine, ['requested']);

    return shown(
      await cancelOrder(tx, member, mine, input.reason, 'guest'),
      await pricingOf(tx, reservation),
    );
  });

/** A guest's services during a stay, under `/portal/v1/me/reservations/{number}`. */
export const guestServiceRoutes = { services: menu, orders, order, cancelOrder: cancelOne };
