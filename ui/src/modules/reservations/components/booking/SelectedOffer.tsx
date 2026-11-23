import { Stay } from '~/components/Cells.tsx';
import type { SelectedOfferProps } from '@/reservations/types/booking.ts';
import { OfferPrice } from './OfferPrice.tsx';

export const SelectedOffer = ({ availability, choice, search }: SelectedOfferProps) => {
  const item = availability.items.find(({ roomType }) => roomType.id === choice.roomTypeId);
  const offer = item?.offers.find(({ ratePlanId }) => ratePlanId === choice.ratePlanId);

  return (
    <div className="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2 rounded-md bg-muted/60 p-3 text-sm">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-medium wrap-anywhere">{item?.roomType.name}</p>
        <p className="text-xs text-muted-foreground wrap-anywhere">{offer?.ratePlanName}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          <Stay checkIn={search.checkIn} checkOut={search.checkOut} />
        </p>
      </div>
      {offer?.price && <OfferPrice price={offer.price} currency={availability.currency} />}
    </div>
  );
};
