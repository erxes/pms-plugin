import { and, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { outlets } from '#/db/schema/restaurant.ts';
import { serviceOrders, services } from '#/db/schema/services.ts';
import { fail, found } from '#/lib/errors.ts';
import { openOrderStatus } from '../models/model.ts';

/** Setting a kitchen and turning it off take conflicting locks. */
export const checkKitchenOutlet = async (tx: Tx, propertyId: string, id?: string | null) => {
  if (!id) return;

  const [outlet] = await tx
    .select({ id: outlets.id })
    .from(outlets)
    .where(and(eq(outlets.id, id), eq(outlets.propertyId, propertyId), eq(outlets.active, true)))
    .for('share');

  found(outlet, 'outlet');
};

export const refuseKitchenInUse = async (tx: Tx, outletId: string) => {
  await tx
    .select({ id: outlets.id })
    .from(outlets)
    .where(eq(outlets.id, outletId))
    .for('no key update');

  const routed = await tx.$count(services, eq(services.kitchenOutletId, outletId));

  const orders = await tx.$count(
    serviceOrders,
    and(eq(serviceOrders.kitchenOutletId, outletId), openOrderStatus()),
  );

  if (routed || orders) {
    throw fail('KITCHEN_IN_USE', 'This kitchen still receives room service or has open orders', {
      services: routed,
      orders,
    });
  }
};
