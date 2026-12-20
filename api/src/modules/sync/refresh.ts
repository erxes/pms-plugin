import { and, eq, ne } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { outletItems } from '#/db/schema/restaurant.ts';
import { services } from '#/db/schema/services.ts';
import { inOrder } from '#/lib/sequence.ts';
import { productsOf } from './core-products.ts';
import { isGoods, refreshMenus, refreshRoomTypes } from './copies.ts';

/**
 * The `products_refresh` job: copies again what each product the menus sell is in erxes. Whether
 * it is goods is set even when the copy looks current, as menu lines made before PMS kept stock
 * have none. Gives how many products it read.
 */
export const refreshProducts = async (orgId: string) => {
  const ids = await withOrg(orgId, async (tx) => [
    ...new Set(
      [
        ...(await tx.selectDistinct({ id: outletItems.productId }).from(outletItems)),
        ...(await tx.selectDistinct({ id: services.productId }).from(services)),
      ].map(({ id }) => id),
    ),
  ]);

  const products = await productsOf(orgId, ids);

  await inOrder(products, (product) =>
    withOrg(orgId, async (tx) => {
      const goods = isGoods(product);

      await tx
        .update(outletItems)
        .set({ goods })
        .where(and(eq(outletItems.productId, product.id), ne(outletItems.goods, goods)));
      await tx
        .update(services)
        .set({ goods })
        .where(and(eq(services.productId, product.id), ne(services.goods, goods)));
      await refreshRoomTypes(tx, product);
      await refreshMenus(tx, product);
    }),
  );

  return products.length;
};
