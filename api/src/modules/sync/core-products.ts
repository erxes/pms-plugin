import type { Product } from '@erxes/core-contract';
import { PLUGIN } from '#/config.ts';
import { core } from '#/core.ts';
import { fail, fromCore } from '#/lib/errors.ts';
import { logger } from '#/runtime/logger.ts';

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

/**
 * What PMS sells is a service in erxes: a menu line by the piece at its price, a room type by
 * the night at no price, since rate plans price the nights.
 */
export const createProduct = (
  org: string,
  product: {
    name: string;
    description?: string;
    price: number;
    currency: string;
    unit?: string;
  } & Partial<Pick<Product, 'code' | 'categoryId' | 'imageIds'>>,
) =>
  core
    .forOrg(org)
    .products.create({ ...product, kind: 'service' })
    .catch(productsFailed);

/**
 * What a new menu line sells: the product erxes has (`productId`), or a new one made from its
 * name and price.
 */
export const productForMenu = (
  org: string,
  {
    productId,
    name,
    price,
    ...details
  }: { productId?: string; name?: string; price?: number } & Partial<
    Pick<Product, 'code' | 'categoryId' | 'imageIds'>
  >,
  currency: string,
) =>
  productId
    ? getProduct(org, productId)
    : createProduct(org, { ...details, name: name ?? '', price: price ?? 0, currency });

/**
 * Takes back a product made for a record PMS then could not save, so erxes keeps no product
 * nothing sells. A failure here is logged: the save's own error is the one the member sees.
 */
export const withdrawProduct = async (org: string, id: string) => {
  try {
    await core.forOrg(org).products.archive({ id });
  } catch (error) {
    logger.error({ orgId: org, productId: id, error }, 'An unused product was left in erxes');
  }
};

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
