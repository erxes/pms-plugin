import type { Offer } from '@/reservations/types/booking.ts';

/** The rates these dates rule out, each with the plan's own reason, said quietly. */
export const RefusedOffers = ({ offers }: { offers: Offer[] }) => (
  <ul className="flex flex-col gap-1 py-1 pr-2 pl-7">
    {offers.map((offer) => (
      <li key={offer.ratePlanId} className="flex min-w-0 flex-col text-xs text-muted-foreground">
        <span className="font-medium wrap-break-word">{offer.ratePlanName}</span>
        <span className="wrap-break-word">{offer.unavailable}</span>
      </li>
    ))}
  </ul>
);
