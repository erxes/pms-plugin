import type { Tx } from '#/db/client.ts';
import { loadPricing, unitPriceFor } from '#/modules/pricing/evaluate.ts';

/** A search prices every offer at the same booking instant. */
export const loadRoomPricing = async (tx: Tx, propertyId: string) => ({
  context: await loadPricing(tx, propertyId, 'room'),
  at: new Date(),
});

export type RoomPricing = Awaited<ReturnType<typeof loadRoomPricing>>;

export const roomPriceFor = (
  { context, at }: RoomPricing,
  productId: string | null,
  unitPrice: number,
  quantity: number,
  subtotal: number,
  arrival: string | null,
) =>
  unitPriceFor(context, {
    productId,
    unitPrice,
    quantity,
    subtotal,
    arrival,
    createdAt: at,
    checkoutAt: at,
  });
