import { Stay } from '~/components/Cells.tsx';
import type { SelectedOfferProps } from '@/reservations/types/booking.ts';
import { OfferPrice } from './OfferPrice.tsx';

export const SelectedOffer = ({ availability, choice, search, action }: SelectedOfferProps) => {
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
