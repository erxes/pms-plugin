import { config } from '#/config.ts';
import { productsOf } from '#/modules/sync/core-products.ts';
import { logger } from '#/runtime/logger.ts';

/**
 * A room type photo's address for a website's `<img src>`, with no key: `GET /public/images/…`
 * (`../http/images.ts`) answers it while the room type is on the website.
 */
const imageUrl = (orgId: string, roomTypeId: string, fileId: string) =>
  `${config.publicUrl}/public/images/${[orgId, roomTypeId, fileId].map(encodeURIComponent).join('/')}`;

interface PhotographedType {
  id: string;
  productId: string | null;
}

/** Each room type's photos in erxes as file ids, main image first; none while its product is archived. */
export const photoIdsOf = async (orgId: string, types: PhotographedType[]) => {
  const ids = [...new Set(types.flatMap((type) => (type.productId ? [type.productId] : [])))];
  const products = ids.length ? await productsOf(orgId, ids) : [];

  const imagesOf = new Map(
    products
      .filter((product) => !product.archivedAt)
      .map((product) => [product.id, product.imageIds]),
  );

  return new Map(types.map((type) => [type.id, imagesOf.get(type.productId ?? '') ?? []]));
};

/** Each room type's photo addresses for its website, main image first. */
export const photosOf = async (orgId: string, types: PhotographedType[]) => {
  try {
    const photos = await photoIdsOf(orgId, types);

    return new Map(
      [...photos].map(([roomTypeId, fileIds]) => [
        roomTypeId,
        fileIds.map((fileId) => imageUrl(orgId, roomTypeId, fileId)),
      ]),
    );
  } catch (error) {
    // The property still answers: its room types show no photos until erxes answers again.
    logger.warn(
      { err: error, orgId, roomTypeIds: types.map((type) => type.id) },
      'room type photos not read from erxes',
    );

    return new Map<string, string[]>(types.map((type) => [type.id, []]));
  }
};
