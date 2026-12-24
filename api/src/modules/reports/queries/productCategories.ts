import { passCoreError } from '@erxes/plugin-sdk';
import { core } from '#/core.ts';
import { productsOf } from '#/modules/sync/core-products.ts';

export interface ProductCategory {
  id: string;
  name: string;
}

/**
 * Each product's current category in core, or null when it has none or core no longer has the
 * product. Asks core for the categories only when a product has one.
 */
export const categoriesOf = async (orgId: string, productIds: string[]) => {
  const products = await productsOf(orgId, productIds).catch(passCoreError('products'));

  const categories = products.some((product) => product.categoryId !== null)
    ? (await core.forOrg(orgId).productCategories.list().catch(passCoreError('product categories')))
        .data
    : [];

  const byId = new Map<string, ProductCategory>(
    categories.map(({ id, name }) => [id, { id, name }]),
  );

  return new Map(
    products.map(({ id, categoryId }) => [id, (categoryId && byId.get(categoryId)) || null]),
  );
};
