import { EntityPicker } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useInHouseStays } from '@/services/hooks/orders/useServiceOrder.ts';
import { stayName } from '@/services/utils/serviceOrder.ts';
import type { StayListProps } from '@/services/types/orders.ts';

/** Guests in the house, found by room, name or reservation number. */
export const StayList = ({ checkAt, propertyId, value, onPick }: StayListProps) => {
  const { t } = useTranslation('pms');
  const { stays, setSearch, loading, error } = useInHouseStays(checkAt, propertyId);

  return (
    <EntityPicker
      items={stays}
      itemKey={(stay) => ({ id: stay.id, label: stayName(stay) })}
      renderItem={(stay) => <span>{stayName(stay)}</span>}
      value={value ? [value.id] : []}
      onValueChange={([id]) => onPick(stays.find((stay) => stay.id === id))}
      onSearchChange={setSearch}
      searchPlaceholder={t('Search guests in the house')}
      loading={loading}
      error={error}
    />
  );
};
