import type { Tx } from '#/db/client.ts';
import { loadPricing, unitPriceFor } from '#/modules/pricing/evaluate.ts';

/** The guest accepts the price when ordering, including a service requested for another day. */
export const servicePrices = async (tx: Tx, propertyId: string) => {
  const pricing = await loadPricing(tx, propertyId, 'service');
  const now = new Date();

  return (service: { price: number; productId: string }, quantity: number) =>
    unitPriceFor(pricing, {
      productId: service.productId,
      unitPrice: service.price,
      quantity,
      subtotal: service.price * quantity,
      createdAt: now,
      checkoutAt: now,
    });
};
