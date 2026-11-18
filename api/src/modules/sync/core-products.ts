import type { Product } from '@erxes/core-contract';
import { PLUGIN } from '#/config.ts';
import { core } from '#/core.ts';
import { fail, fromCore } from '#/errors.ts';
import { logger } from '#/logger.ts';

const productsFailed = fromCore('products', 'product');

export const getProduct = async (org: string, id: string) => {
  const product = await core.forOrg(org).products.get({ id }).catch(productsFailed);

  if (product.archivedAt) {
    throw fail('PRODUCT_ARCHIVED', `${product.name} is archived in erxes`);
  }

  return product;
};

/** The product's own price, when it is in `currency`; a price in another one must be entered. */
export const productPriceIn = (currency: string, product: Product) => {
  if (product.currency && product.currency !== currency) {
    throw fail(
      'CURRENCY_MISMATCH',
      `Enter a price in ${currency}: ${product.name} is in ${product.currency}`,
      { currency },
    );
  }

  return product.price;
};

export const markUsed = async (org: string, product: Product) => {
  if (product.plugins.includes(PLUGIN)) return;

  await core
    .forOrg(org)
    .products.use({ ids: [product.id], used: true })
    .catch((error: unknown) => {
      logger.warn({ err: error, productId: product.id }, 'product not marked as used by pms');
    });
};

/** A service the hotel sells by the piece: erxes keeps its name and price, the menu line the rest. */
export const createServiceProduct = (
  org: string,
  service: { name: string; price: number; currency: string },
) =>
  core
    .forOrg(org)
    .products.create({ ...service, kind: 'service' })
    .catch(productsFailed);

interface RoomProduct {
  name: string;
  description?: string;
  currency: string;
}

export const createRoomProduct = (org: string, room: RoomProduct) =>
  core
    .forOrg(org)
    .products.create({ ...room, kind: 'service', unit: 'night', price: 0 })
    .catch(productsFailed);

/** Changes what erxes keeps of the product a room type or a menu line sells. */
export const updateProduct = (
  org: string,
  id: string,
  fields: Partial<Pick<Product, 'name' | 'code' | 'categoryId' | 'imageIds'>> & {
    description?: string;
  },
) =>
  core
    .forOrg(org)
    .products.update({ id, ...fields })
    .catch(productsFailed);
