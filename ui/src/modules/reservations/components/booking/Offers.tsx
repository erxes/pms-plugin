import { ChoiceboxGroup } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { bookable } from '@/reservations/utils/offerSelection.ts';
import type { OffersProps } from '@/reservations/types/booking.ts';
import { RoomTypeOffers } from './RoomTypeOffers.tsx';

export const Offers = ({ availability, choice, onChoose }: OffersProps) => {
  const { t } = useTranslation('pms');
  const title = t('Room and rate');

  const rooms = availability.items.map((item) => (
    <RoomTypeOffers key={item.roomType.id} item={item} currency={availability.currency} />
  ));

  const hasBookable = availability.items.some((item) =>
    item.offers.some((offer) => bookable(item, offer)),
  );

  return (
    <section className="flex flex-col gap-3 px-2 py-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {hasBookable ? (
        <ChoiceboxGroup
          aria-label={title}
          value={choice ? `${choice.roomTypeId}:${choice.ratePlanId}` : ''}
          onValueChange={(value) => {
            const [roomTypeId, ratePlanId] = value.split(':');

            if (roomTypeId && ratePlanId) onChoose({ roomTypeId, ratePlanId });
          }}
        >
          {rooms}
        </ChoiceboxGroup>
      ) : (
        rooms
      )}
      {!rooms.length && (
        <p className="px-2 text-xs text-muted-foreground">{t('No room types to sell')}</p>
      )}
    </section>
  );
};
