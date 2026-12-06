import type { GuestStepProps } from '@/reservations/types/booking.ts';
import { BookingRows } from './BookingRows.tsx';
import { SelectedOffer } from './SelectedOffer.tsx';
import { CompanyRow } from '@/reservations/components/CompanyRow.tsx';

export const GuestStep = ({
  stay,
  search,
  availability,
  guest,
  onGuest,
  hidden,
  roomId,
  companyId,
}: GuestStepProps) => {
  return (
    <fieldset className="min-w-0 space-y-4" hidden={hidden} disabled={hidden}>
      {availability && (
        <SelectedOffer availability={availability} choice={stay.choice} search={search} />
      )}
      <BookingRows
        propertyId={stay.propertyId}
        roomTypeId={stay.choice.roomTypeId}
        roomId={roomId}
        stay={{ checkIn: search.checkIn, checkOut: search.checkOut }}
        guest={guest}
        onGuest={onGuest}
      />
      <CompanyRow initial={companyId ?? null} />
    </fieldset>
  );
};
