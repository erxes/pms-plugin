import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Money } from '../components/Cells.tsx';
import { type ActiveProperty, ErrorText } from '../components/Page.tsx';
import type { Outputs } from '../lib/api.ts';
import { label } from '../lib/format.ts';
import { orpc } from '../orpc.ts';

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

type Available = Outputs['availability']['search']['items'][number];

type Offer = Available['offers'][number];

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
  const refusal = offer.unavailable ?? (soldOut ? t('Sold out') : null);

  return (
    <button
      type="button"
      disabled={refusal !== null}
      onClick={onChoose}
      className={
        chosen
          ? 'flex items-center justify-between gap-3 rounded-md border border-primary bg-accent p-3 text-left text-sm'
          : 'flex items-center justify-between gap-3 rounded-md border p-3 text-left text-sm hover:bg-accent disabled:opacity-60'
      }
    >
      <span className="flex flex-col gap-1">
        <span className="font-medium">{offer.ratePlanName}</span>
        <span className="text-xs text-muted-foreground">{t(label(offer.mealPlan))}</span>
      </span>
      {refusal ? (
        <span className="text-xs text-destructive">{refusal}</span>
      ) : (
        offer.price && (
          <span className="font-semibold">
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
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-sm">
        <span className="font-semibold">{item.roomType.name}</span>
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
  property,
  search,
  choice,
  onChoose,
}: {
  property: ActiveProperty;
  search: Search;
  choice: Choice | null;
  onChoose: (choice: Choice) => void;
}) => {
  const { t } = useTranslation('pms');

  const offers = useQuery(
    orpc.availability.search.queryOptions({ input: { propertyId: property.id, ...search } }),
  );

  if (offers.isPending) return <p className="text-sm text-muted-foreground">{t('Loading…')}</p>;

  if (offers.error) return <ErrorText error={offers.error} />;

  return (
    <section className="flex flex-col gap-4">
      <h3 className="text-sm font-semibold">{t('Choose a room and rate')}</h3>
      {offers.data.items.map((item) => (
        <RoomTypeOffers
          key={item.roomType.id}
          item={item}
          currency={offers.data.currency}
          choice={choice}
          onChoose={onChoose}
        />
      ))}
      {!offers.data.items.length && (
        <p className="text-sm text-muted-foreground">{t('No room types to sell')}</p>
      )}
    </section>
  );
};
