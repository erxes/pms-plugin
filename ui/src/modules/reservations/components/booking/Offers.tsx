import { Accordion } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { OffersProps } from '@/reservations/types/booking.ts';
import { RoomTypeOffers } from './RoomTypeOffers.tsx';

export const Offers = ({ availability, choice, onChoose }: OffersProps) => {
  const { t } = useTranslation('pms');
  const title = t('Room and rate');

  const { items, currency } = availability;
  const single = items.length === 1 && items[0]?.available ? items[0].roomType.id : undefined;
  const first = choice?.roomTypeId ?? single;

  return (
    <section className="@container flex min-w-0 flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {items.length ? (
        <div className="border-t">
          <Accordion defaultValue={first ? [first] : []}>
            {items.map((item) => (
              <RoomTypeOffers
                key={item.roomType.id}
                item={item}
                currency={currency}
                selectedRate={
                  choice?.roomTypeId === item.roomType.id ? choice.ratePlanId : undefined
                }
                onChoose={onChoose}
              />
            ))}
          </Accordion>
        </div>
      ) : (
        <Blank
          icon={FIELD_ICONS.roomType}
          title={t('No room types to sell')}
          hint={t(
            'offers-no-room-types-hint',
            'Add a room type with rooms and a rate plan to sell it here.',
          )}
        />
      )}
    </section>
  );
};
