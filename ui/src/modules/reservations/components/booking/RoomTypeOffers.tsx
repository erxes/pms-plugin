import { Badge, Button, Collapsible } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { RoomTypeOffersProps } from '@/reservations/types/booking.ts';
import { OfferChoice } from './OfferChoice.tsx';
import { RefusedOffers } from './RefusedOffers.tsx';

export const RoomTypeOffers = ({ item, currency }: RoomTypeOffersProps) => {
  const { t } = useTranslation('pms');
  const soldOut = item.available < 1;
  const open = soldOut ? [] : item.offers.filter((offer) => offer.unavailable === null);
  const refused = item.offers.filter((offer) => offer.unavailable !== null);

  return (
    <section className="flex min-w-0 flex-col gap-1.5">
      <h4 className="flex items-baseline justify-between gap-2 text-sm">
        <span className="min-w-0 font-medium wrap-anywhere">{item.roomType.name}</span>
        <Badge className="shrink-0" variant={soldOut ? 'secondary' : 'success'}>
          {soldOut
            ? t('Sold out')
            : t('rooms-free', { defaultValue: '{{count}} free', count: item.available })}
        </Badge>
      </h4>
      {open.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {open.map((offer) => (
            <OfferChoice
              key={offer.ratePlanId}
              offer={offer}
              currency={currency}
              value={`${item.roomType.id}:${offer.ratePlanId}`}
              roomType={item.roomType.name}
            />
          ))}
        </div>
      )}
      {!soldOut && refused.length > 0 && (
        <Collapsible>
          <Collapsible.Trigger render={<Button variant="ghost" size="sm" />}>
            <Collapsible.TriggerIcon aria-hidden />
            {t('offers-refused', {
              defaultValue: '{{count}} not available for these dates',
              count: refused.length,
            })}
          </Collapsible.Trigger>
          <Collapsible.Panel>
            <RefusedOffers offers={refused} />
          </Collapsible.Panel>
        </Collapsible>
      )}
      {!item.offers.length && (
        <p className="px-2 text-xs text-muted-foreground">{t('No active rate plans')}</p>
      )}
    </section>
  );
};
