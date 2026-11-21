import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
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
  change,
}: GuestStepProps) => {
  const { t } = useTranslation('pms');

  const back = (
    <Button type="button" variant="ghost" size="sm" onClick={change}>
      {t('reservation-edit-stay', 'Change stay')}
    </Button>
  );

  return (
    <fieldset className="min-w-0" hidden={hidden} disabled={hidden}>
      {availability ? (
        <SelectedOffer
          availability={availability}
          choice={stay.choice}
          search={search}
          action={back}
        />
      ) : (
        back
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
