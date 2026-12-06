import { createContext, use } from 'react';
import type { Outputs } from '~/lib/api.ts';

export type ActiveProperty = Outputs['property']['list']['items'][number];

/** The property a `ScopedPage` works in, for what its page lists and creates. */
export const ScopedPropertyContext = createContext<ActiveProperty | null>(null);

/**
 * The property of the `ScopedPage` around the caller. Outside one there is no property to work
 * in, and a list must not fall back to every property's records, so it throws.
 */
export const useScopedProperty = (): ActiveProperty => {
  const property = use(ScopedPropertyContext);

  if (!property) throw new Error('useScopedProperty is used outside a ScopedPage');

  return property;
};
