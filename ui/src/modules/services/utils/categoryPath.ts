import type { ProductCategory } from '@erxes/core-contract';

/** `Spa › Massage`: a category under its parents. */
export const pathOf = (category: ProductCategory, all: ProductCategory[]): string => {
  const parent = all.find((other) => other.id === category.parentId);

  return parent ? `${pathOf(parent, all)} › ${category.name}` : category.name;
};
