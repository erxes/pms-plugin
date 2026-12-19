import { IconCheck } from '@tabler/icons-react';
import { Accordion, Badge, Button, ChoiceboxGroup, Collapsible } from 'erxes-ui';
import { useMoneyText } from '~/lib/money.ts';
import { useTranslation } from 'react-i18next';
import type { Available, Offer, RoomTypeOffersProps } from '@/reservations/types/booking.ts';
import { bookable } from '@/reservations/utils/offerSelection.ts';
import { Blank } from '~/components/Blank.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { OfferChoice } from './OfferChoice.tsx';
import { RefusedOffers } from './RefusedOffers.tsx';

const RoomSummary = ({
  item,
  currency,
  selected,
  total,
}: {
  item: Available;
  currency: string;
  selected?: Offer;
  total?: number;
}) => {
  const { t } = useTranslation('pms');
  const money = useMoneyText();
  const soldOut = item.available < 1;
  const amount = total === undefined ? undefined : money(total, currency);

  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 pr-2 text-sm">
      <span className="min-w-0 flex-1 wrap-anywhere">
        <span className="block font-medium">{item.roomType.name}</span>
        {selected && (
          <span className="flex items-center gap-1 text-xs font-normal text-muted-foreground">
            <IconCheck className="size-3.5 shrink-0 text-primary-text" aria-hidden />
            <span>
              <span className="sr-only">{t('booking-selected-rate', 'Selected rate')} </span>
              {selected.ratePlanName}
            </span>
          </span>
        )}
      </span>
      <span className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
        <Badge className="shrink-0" variant={soldOut ? 'secondary' : 'success'}>
          {soldOut
            ? t('Sold out')
            : t('rooms-free', { defaultValue: '{{count}} free', count: item.available })}
        </Badge>
        <span className="text-right text-xs font-medium tabular-nums @md:min-w-44">
          {!soldOut &&
            (amount
              ? selected
                ? amount
                : t('booking-rate-from', 'From {{amount}}', { amount })
              : t('booking-no-rates', 'No available rates'))}
        </span>
      </span>
    </span>
  );
};

export const RoomTypeOffers = ({ item, currency, selectedRate, onChoose }: RoomTypeOffersProps) => {
  const { t } = useTranslation('pms');
  const { roomType, offers } = item;
  const soldOut = item.available < 1;
  const open = offers.filter((offer) => bookable(item, offer));
  const refused = offers.filter((offer) => offer.unavailable !== null);
  const selected = open.find((offer) => offer.ratePlanId === selectedRate);

  const lowest = open.reduce<number | undefined>(
    (found, { price }) => (price ? Math.min(found ?? price.total, price.total) : found),
    undefined,
  );

  return (
    <Accordion.Item value={roomType.id} disabled={soldOut}>
      <Accordion.Trigger>
        <RoomSummary
          item={item}
          currency={currency}
          selected={selected}
          total={selected?.price?.total ?? lowest}
        />
      </Accordion.Trigger>
      <Accordion.Panel>
        <div className="flex flex-col gap-2">
          {open.length > 0 && (
            <ChoiceboxGroup
              aria-label={roomType.name}
              value={selected?.ratePlanId ?? ''}
              onValueChange={(ratePlanId) => onChoose({ roomTypeId: roomType.id, ratePlanId })}
            >
              {open.map((offer) => (
                <OfferChoice key={offer.ratePlanId} offer={offer} currency={currency} />
              ))}
            </ChoiceboxGroup>
          )}
          {refused.length > 0 && (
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
          {!offers.length && (
            <Blank
              icon={FIELD_ICONS.ratePlan}
              title={t('No active rate plans')}
              hint={t(
                'offers-no-rate-plans-hint',
                'Activate a rate plan for this room type in Rates.',
              )}
            />
          )}
        </div>
      </Accordion.Panel>
    </Accordion.Item>
  );
};
