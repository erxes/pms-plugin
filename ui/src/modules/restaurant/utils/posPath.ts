import { PROPERTY_QUERY } from '~/lib/property.tsx';
import { CHECK_QUERY, OUTLET_QUERY } from '@/restaurant/hooks/useOutletChoice.ts';

/** The point of sale with a check on it. */
export const posPath = (check: { id: string; outletId: string; propertyId: string }) =>
  `/pms/pos?${new URLSearchParams({ [PROPERTY_QUERY]: check.propertyId, [OUTLET_QUERY]: check.outletId, [CHECK_QUERY]: check.id })}`;
