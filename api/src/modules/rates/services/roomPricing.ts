import type { Tx } from '#/db/client.ts';
import { loadPricing, unitPriceFor } from '#/modules/pricing/evaluate.ts';
import { loadGuest } from '#/modules/pricing/guest.ts';

/** Who a stay is booked for; rules for some guests price only their stays. */
export interface Booker {
  orgId: string;
  customerId: string | null;
}

/** A search prices every offer at the same booking instant. Without a booker it is a public price. */
export const loadRoomPricing = async (tx: Tx, propertyId: string, booker?: Booker) => {
  const context = await loadPricing(tx, propertyId, 'room');

  return {
    context,
    guest: booker ? await loadGuest(booker.orgId, booker.customerId, context.rules) : null,
    at: new Date(),
  };
};

export type RoomPricing = Awaited<ReturnType<typeof loadRoomPricing>>;

export const roomPriceFor = (
  { context, guest, at }: RoomPricing,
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
    guest,
    createdAt: at,
    checkoutAt: at,
  });
