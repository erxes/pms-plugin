import type { Tx } from '#/db/client.ts';
import { loadPricing, unitPriceFor } from '#/modules/pricing/evaluate.ts';

type MenuPricing = Awaited<ReturnType<typeof loadPricing>>;

type Product = { productId: string; categoryId: string | null };

type BasketLine = Product & { unitPrice: number; baseUnitPrice?: number | null; quantity: number };

const basePrice = (line: BasketLine) => line.baseUnitPrice ?? line.unitPrice;

/** One serving sold by itself. Quantity and spend tiers use the full basket when ordering. */
export const priceMenu = async <T extends Product & { price: number }>(
  tx: Tx,
  propertyId: string,
  items: T[],
) => {
  const pricing = await loadPricing(tx, propertyId, 'restaurant');
  const now = new Date();

  return items.map((item) => ({
    ...item,
    price: unitPriceFor(pricing, {
      ...item,
      unitPrice: item.price,
      quantity: 1,
      subtotal: item.price,
      createdAt: now,
      checkoutAt: now,
    }),
  }));
};

/** Notes and kitchen tickets can separate the same product into several lines. */
export const priceBasket = <T extends BasketLine>(
  pricing: MenuPricing,
  lines: T[],
  createdAt: Date,
  checkoutAt: Date,
) => {
  const counts = new Map<string, number>();
  let subtotal = 0;

  for (const line of lines) {
    counts.set(line.productId, (counts.get(line.productId) ?? 0) + line.quantity);
    subtotal += basePrice(line) * line.quantity;
  }

  return lines.map((line) => ({
    ...line,
    unitPrice: unitPriceFor(pricing, {
      productId: line.productId,
      categoryId: line.categoryId,
      unitPrice: basePrice(line),
      quantity: counts.get(line.productId) ?? line.quantity,
      subtotal,
      createdAt,
      checkoutAt,
    }),
  }));
};
