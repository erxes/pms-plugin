import type { Product } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { PLUGIN } from '#/config.ts';
import { core } from '#/core.ts';
import { logger } from '#/logger.ts';

const fromCore = (error: unknown): never => {
  if (error instanceof ORPCError && error.code === 'NOT_FOUND') {
    throw new ORPCError('BAD_REQUEST', { message: 'No such product in erxes' });
  }

  throw new ORPCError('SERVICE_UNAVAILABLE', {
    message: 'erxes products could not be reached. Try again shortly.',
    cause: error,
  });
};

export const getProduct = async (org: string, id: string) => {
  const product = await core.forOrg(org).products.get({ id }).catch(fromCore);

  if (product.archivedAt) {
    throw new ORPCError('BAD_REQUEST', { message: `${product.name} is archived in erxes` });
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
    .catch(fromCore);

export const updateRoomProduct = (
  org: string,
  id: string,
  fields: Partial<Pick<RoomProduct, 'name' | 'description'>>,
) =>
  core
    .forOrg(org)
    .products.update({ id, ...fields })
    .catch(fromCore);
