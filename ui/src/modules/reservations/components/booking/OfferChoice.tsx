import { ChoiceboxGroup } from 'erxes-ui';
import { useLabel } from '~/lib/format.ts';
import type { OfferChoiceProps } from '@/reservations/types/booking.ts';
import { OfferPrice } from './OfferPrice.tsx';

/** A rate that can be booked: a row that reads as a radio button, its price at the right. */
export const OfferChoice = ({ offer, currency, value, roomType }: OfferChoiceProps) => {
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
