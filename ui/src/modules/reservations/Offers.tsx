import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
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

const OfferButton = ({
  offer,
  currency,
  soldOut,
  chosen,
  onChoose,
}: {
  offer: Offer;
  currency: string;
  soldOut: boolean;
  chosen: boolean;
  onChoose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const refusal = offer.unavailable ?? (soldOut ? t('Sold out') : null);

  return (
    <button
      type="button"
      disabled={refusal !== null}
      aria-pressed={chosen}
      onClick={onChoose}
      className={
        chosen
          ? 'flex items-center justify-between gap-3 rounded-md border border-primary bg-accent px-2 py-1.5 text-left text-xs'
          : 'flex items-center justify-between gap-3 rounded-md border px-2 py-1.5 text-left text-xs hover:bg-accent disabled:opacity-60'
      }
    >
      <span className="flex flex-col gap-0.5">
        <span className="font-medium">{offer.ratePlanName}</span>
        <span className="text-muted-foreground">{valueName(offer.mealPlan)}</span>
      </span>
      {refusal ? (
        <span className="text-destructive">{refusal}</span>
      ) : (
        offer.price && (
          <span className="font-semibold tabular-nums">
            <Money amount={offer.price.total} currency={currency} />
          </span>
        )
      )}
    </button>
  );
};

const RoomTypeOffers = ({
  item,
  currency,
  choice,
  onChoose,
}: {
  item: Available;
  currency: string;
  choice: Choice | null;
  onChoose: (choice: Choice) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium">{item.roomType.name}</span>
        <span className="text-muted-foreground">
          {t('rooms-free', { defaultValue: '{{count}} free', count: item.available })}
        </span>
      </div>
      {item.offers.map((offer) => (
        <OfferButton
          key={offer.ratePlanId}
          offer={offer}
          currency={currency}
          soldOut={item.available < 1}
          chosen={choice?.roomTypeId === item.roomType.id && choice.ratePlanId === offer.ratePlanId}
          onChoose={() => onChoose({ roomTypeId: item.roomType.id, ratePlanId: offer.ratePlanId })}
        />
      ))}
      {!item.offers.length && (
        <p className="text-xs text-muted-foreground">{t('No active rate plans')}</p>
      )}
    </div>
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

  return (
    <PanelSection title={t('Room and rate')} nested>
      <div className="flex flex-col gap-3 px-2 py-1">
        {availability.items.map((item) => (
          <RoomTypeOffers
            key={item.roomType.id}
            item={item}
            currency={availability.currency}
            choice={choice}
            onChoose={onChoose}
          />
        ))}
        {!availability.items.length && (
          <p className="text-xs text-muted-foreground">{t('No room types to sell')}</p>
        )}
      </div>
    </PanelSection>
  );
};
