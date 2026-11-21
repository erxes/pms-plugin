import { Spinner, type TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { PanelForm } from '~/components/Panel.tsx';
import { useReservationBooking } from '@/reservations/hooks/booking/useReservationBooking.ts';
import { GuestStep } from './GuestStep.tsx';
import { Offers } from './Offers.tsx';
import { SearchRows } from './SearchRows.tsx';
import { StepHeading } from './StepHeading.tsx';

export const ReservationNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');

  const { draft, step, booking, roomId, needsChoice, pending, error, save, editStay } =
    useReservationBooking(defaults, onCreated);

  const { propertyId, choice, availability } = draft;

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={pending}
      error={error ?? (needsChoice ? { message: t('Choose a room and rate') } : null)}
      submit={step === 'stay' ? t('Continue') : t('Create reservation')}
    >
      <StepHeading step={step} />
      {step === 'stay' ? (
        <>
          <SearchRows
            propertyId={propertyId}
            search={draft.search}
            onProperty={draft.setProperty}
            onSearch={draft.setSearch}
          />
          {availability.isFetching && !availability.data && <Spinner />}
          <ErrorText error={availability.error} />
          {propertyId && draft.search.checkOut <= draft.search.checkIn && (
            <p className="text-xs text-muted-foreground">
              {t('reservation-date-order', 'Choose a departure date after arrival.')}
            </p>
          )}
          {availability.data && (
            <Offers availability={availability.data} choice={choice} onChoose={draft.setChoice} />
          )}
        </>
      ) : null}
      {booking && (
        <GuestStep
          stay={booking}
          search={draft.search}
          availability={availability.data}
          guest={draft.guest}
          onGuest={draft.setGuest}
          hidden={step === 'stay'}
          roomId={roomId}
          change={editStay}
        />
      )}
    </PanelForm>
  );
};
