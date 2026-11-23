import type { GuestStepProps } from '@/reservations/types/booking.ts';
import { BookingRows } from './BookingRows.tsx';
import { SelectedOffer } from './SelectedOffer.tsx';

export const GuestStep = ({
  stay,
  search,
  availability,
  guest,
  onGuest,
  hidden,
  roomId,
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
        stayDates={`${search.checkIn}:${search.checkOut}`}
        guest={guest}
        onGuest={onGuest}
      />
    </fieldset>
  );
};
