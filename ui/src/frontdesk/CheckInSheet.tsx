import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { GuestName, Stay } from '../components/Cells.tsx';
import { FormSheet, FormSwitch, FormTextarea, SaveForm } from '../components/Forms.tsx';
import { Facts } from '../components/Page.tsx';
import { checked, text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import type { Arrival } from './board.ts';
import { RoomPicker, roomOf } from './RoomPicker.tsx';

const CheckInForm = ({
  propertyId,
  reservation,
  onClose,
}: {
  propertyId: string;
  reservation: Arrival;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const checkIn = useMutation(orpc.stay.checkIn.mutationOptions(useAfterChange(onClose)));

  const save = (form: FormData) =>
    checkIn.mutate({
      reservationId: reservation.id,
      roomId: roomOf(form) ?? undefined,
      idVerified: checked(form, 'idVerified'),
      notes: text(form, 'notes'),
    });

  return (
    <SaveForm save={save} error={checkIn.error} pending={checkIn.isPending} submit={t('Check in')}>
      <Facts
        rows={[
          [t('Guest'), <GuestName key="guest" name={reservation.guestName} />],
          [t('Reservation'), reservation.number],
          [t('Room type'), reservation.roomTypeName],
          [
            t('Dates'),
            <Stay key="dates" checkIn={reservation.checkIn} checkOut={reservation.checkOut} />,
          ],
        ]}
      />
      {reservation.roomNumber ? (
        <p className="text-sm">{`${t('Room')} ${reservation.roomNumber}`}</p>
      ) : (
        <RoomPicker
          label={t('Room')}
          propertyId={propertyId}
          roomTypeId={reservation.roomTypeId}
          readyOnly
        />
      )}
      <FormSwitch label={t('ID checked')} name="idVerified" />
      <FormTextarea label={t('Notes')} name="notes" rows={3} />
    </SaveForm>
  );
};

export const CheckInSheet = ({
  propertyId,
  reservation,
  onClose,
}: {
  propertyId: string;
  reservation: Arrival | null;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={reservation !== null} onClose={onClose} title={t('Check in')}>
      {reservation && (
        <CheckInForm propertyId={propertyId} reservation={reservation} onClose={onClose} />
      )}
    </FormSheet>
  );
};
