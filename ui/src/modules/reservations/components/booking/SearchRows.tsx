import { Input } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowRange } from '~/components/DateRows.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useHotelToday } from '~/lib/property.tsx';
import { PropertyRow } from '@/rooms/Pickers.tsx';
import type { SearchRowsProps } from '@/reservations/types/booking.ts';
import { count } from '@/reservations/utils/bookingValues.ts';

export const SearchRows = ({ propertyId, search, onProperty, onSearch }: SearchRowsProps) => {
  const { t } = useTranslation('pms');
  const today = useHotelToday(propertyId);

  return (
    <>
      <PropertyRow value={propertyId} onChange={onProperty} />
      <RowRange
        label={t('Dates')}
        nights
        icon={FIELD_ICONS.date}
        names={['checkIn', 'checkOut']}
        required
        min={today}
        value={{ from: search.checkIn, to: search.checkOut }}
        onChange={({ from, to }) => onSearch({ ...search, checkIn: from, checkOut: to })}
      />
      <div className="grid grid-cols-2 gap-3 pt-1">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t('Adults')}
          <Input
            type="number"
            name="adults"
            min={1}
            max={50}
            required
            defaultValue={search.adults}
            onChange={(event) => onSearch({ ...search, adults: count(event.target.value, 1) })}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t('Children')}
          <Input
            type="number"
            name="children"
            min={0}
            max={50}
            defaultValue={search.children}
            onChange={(event) => onSearch({ ...search, children: count(event.target.value, 0) })}
          />
        </label>
      </div>
    </>
  );
};
