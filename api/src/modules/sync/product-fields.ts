import { z } from 'zod';
import { Id, Short } from '#/lib/validation.ts';

/** What erxes keeps of a menu line's product, beside its name. */
export const ProductDetails = z.object({
  code: z.string().trim().min(1).max(100).nullable().optional(),
  categoryId: Id.nullable().optional(),
  /** Core file ids; the first is the main image. */
  imageIds: z.array(Id).max(20).optional(),
});

export const OfProduct = ProductDetails.extend({ name: Short.min(1).optional() });

/** The product fields an edit changes, or null when it changes none of them. */
export const productChanges = (before: { name: string }, input: z.infer<typeof OfProduct>) => {
  const { name, ...rest } = OfProduct.parse(input);
  const changes = { ...rest, ...(name !== undefined && name !== before.name ? { name } : {}) };

  return Object.values(changes).some((value) => value !== undefined) ? changes : null;
};
