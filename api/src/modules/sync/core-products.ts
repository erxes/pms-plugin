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

export const markUsed = async (org: string, product: Product) => {
  if (product.plugins.includes(PLUGIN)) return;

  await core
    .forOrg(org)
    .products.use({ ids: [product.id], used: true })
    .catch((error: unknown) => {
      logger.warn({ err: error, productId: product.id }, 'product not marked as used by pms');
    });
};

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

export const updateRoomProduct = (
  org: string,
  id: string,
  fields: Partial<Pick<RoomProduct, 'name' | 'description'>>,
) =>
  core
    .forOrg(org)
    .products.update({ id, ...fields })
    .catch(productsFailed);
