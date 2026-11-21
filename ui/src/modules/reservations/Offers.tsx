import { Badge, Button, ChoiceboxGroup, Collapsible, useMoney } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Stay } from '~/components/Cells.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useLabel } from '~/lib/format.ts';

export interface Search {
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
}

export interface Choice {
  roomTypeId: string;
  ratePlanId: string;
}

export type Availability = Outputs['availability']['search'];

type Available = Availability['items'][number];

type Offer = Available['offers'][number];

const bookable = (item: Available, offer: Offer) =>
  offer.unavailable === null && item.available > 0;

const cheapest = (availability: Availability, roomTypeId?: string) =>
  availability.items
    .filter((item) => !roomTypeId || item.roomType.id === roomTypeId)
    .flatMap((item) =>
      item.offers
        .filter((offer) => bookable(item, offer))
        .map((offer) => ({
          roomTypeId: item.roomType.id,
          ratePlanId: offer.ratePlanId,
          total: offer.price?.total ?? Number.POSITIVE_INFINITY,
        })),
    )
    .toSorted((a, b) => a.total - b.total)[0];

export const firstOffer = (availability: Availability | undefined, roomTypeId?: string) => {
  const best = availability && cheapest(availability, roomTypeId);

  return best ? { roomTypeId: best.roomTypeId, ratePlanId: best.ratePlanId } : null;
};

export const isBookable = (availability: Availability | undefined, choice: Choice) =>
  availability?.items.some(
    (item) =>
      item.roomType.id === choice.roomTypeId &&
      item.offers.some((offer) => offer.ratePlanId === choice.ratePlanId && bookable(item, offer)),
  );

/** What one night comes to when the stay is longer than a night; null for a single night. */
const nightly = (price: NonNullable<Offer['price']>) => {
  const count = price.nights.length;

  if (count < 2) return null;

  return {
    amount: Math.round(price.total / count),
    even: price.nights.every((night) => night.price === price.nights[0]?.price),
  };
};

const OfferPrice = ({
  price,
  currency,
}: {
  price: NonNullable<Offer['price']>;
  currency: string;
}) => {
  const { t } = useTranslation('pms');
  const money = useMoney();
  const night = nightly(price);

  return (
    <span className="ml-auto flex max-w-1/2 shrink-0 flex-col items-end gap-0.5 text-right wrap-break-word">
      <span className="font-semibold tabular-nums">{money(price.total, currency)}</span>
      {night && (
        <span className="text-muted-foreground tabular-nums">
          {night.even
            ? t('offer-per-night', '{{amount}} per night', {
                amount: money(night.amount, currency),
              })
            : t('offer-average-night', '{{amount}} per night on average', {
                amount: money(night.amount, currency),
              })}
        </span>
      )}
    </span>
  );
};

/** A rate that can be booked: a row that reads as a radio button, its price at the right. */
const OfferChoice = ({
  offer,
  currency,
  value,
  roomType,
}: {
  offer: Offer;
  currency: string;
  value: string;
  roomType: string;
}) => {
  const valueName = useLabel();

  return (
    <div className="min-w-0 rounded-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
      <ChoiceboxGroup.Item value={value}>
        <span className="flex items-center gap-2">
          <span className="sr-only">{roomType} </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium wrap-break-word">{offer.ratePlanName}</span>
            <span className="text-xs font-normal text-muted-foreground">
              {valueName(offer.mealPlan)}
            </span>
          </span>
          {offer.price && <OfferPrice price={offer.price} currency={currency} />}
        </span>
      </ChoiceboxGroup.Item>
    </div>
  );
};

/** The rates these dates rule out, each with the plan's own reason, said quietly. */
const Refused = ({ offers }: { offers: Offer[] }) => (
  <ul className="flex flex-col gap-1 py-1 pr-2 pl-7">
    {offers.map((offer) => (
      <li key={offer.ratePlanId} className="flex min-w-0 flex-col text-xs text-muted-foreground">
        <span className="font-medium wrap-break-word">{offer.ratePlanName}</span>
        <span className="wrap-break-word">{offer.unavailable}</span>
      </li>
    ))}
  </ul>
);

const RoomTypeOffers = ({ item, currency }: { item: Available; currency: string }) => {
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
            <Refused offers={refused} />
          </Collapsible.Panel>
        </Collapsible>
      )}
      {!item.offers.length && (
        <p className="px-2 text-xs text-muted-foreground">{t('No active rate plans')}</p>
      )}
    </section>
  );
};

export const Offers = ({
  availability,
  choice,
  onChoose,
}: {
  availability: Availability;
  choice: Choice | null;
  onChoose: (choice: Choice) => void;
}) => {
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

export const SelectedOffer = ({
  availability,
  choice,
  search,
  action,
}: {
  availability: Availability;
  choice: Choice;
  search: Search;
  action: ReactNode;
}) => {
  const item = availability.items.find(({ roomType }) => roomType.id === choice.roomTypeId);
  const offer = item?.offers.find(({ ratePlanId }) => ratePlanId === choice.ratePlanId);

  return (
    <div className="mb-3 min-w-0 rounded-md bg-muted/60 px-3 py-2.5 text-sm">
      <div className="space-y-1">
        <p className="font-medium wrap-anywhere">{item?.roomType.name}</p>
        <p className="text-xs text-muted-foreground wrap-anywhere">{offer?.ratePlanName}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          <Stay checkIn={search.checkIn} checkOut={search.checkOut} />
        </p>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        {action}
        {offer?.price && <OfferPrice price={offer.price} currency={availability.currency} />}
      </div>
    </div>
  );
};
