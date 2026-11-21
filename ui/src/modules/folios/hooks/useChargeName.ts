import { useTranslation } from 'react-i18next';
import type { Item } from '@/folios/types/folio.ts';

/** What the system posts, by `sourceType` (the API's `SYSTEM_SOURCES`). */
const SYSTEM: Partial<Record<string, string>> = {
  room_night: 'Room night',
  discount: 'Discount',
  cancellation_fee: 'Cancellation fee',
  no_show_fee: 'No-show fee',
  early_departure_fee: 'Early departure fee',
  shortening_fee: 'Shortened stay fee',
};

/**
 * A charge's name: what the system posts in the member's language, what a member typed as typed.
 * The stored description stays English for receipts and the API.
 */
export const useChargeName = () => {
  const { t } = useTranslation('pms');

  return (item: Pick<Item, 'description' | 'sourceType'>) => {
    const system = item.sourceType ? SYSTEM[item.sourceType] : undefined;

    return system ? t(system) : item.description;
  };
};
