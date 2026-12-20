import { Spinner, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { RowSwitch } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { GroupNew } from '@/reservations/components/groups/GroupNew.tsx';
import { useTranslation } from 'react-i18next';
import { NoProperty } from '~/components/NoProperty.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useReservationBooking } from '@/reservations/hooks/booking/useReservationBooking.ts';
import { given } from '@/reservations/utils/bookingDefaults.ts';
import { usePropertyAtOpen } from '~/lib/property.tsx';
import { GuestStep } from './GuestStep.tsx';
import { Offers } from './Offers.tsx';
import { ReservationStepForm } from './ReservationStepForm.tsx';
import { SearchRows } from './SearchRows.tsx';
import { StepHeading } from './StepHeading.tsx';

const ReservationWizard = ({
  defaults,
  onCreated,
  onCancel,
  propertyId,
}: TRecordDraftProps & { propertyId: string }) => {
  const { t } = useTranslation('pms');

  const { draft, step, booking, roomId, needsChoice, pending, error, save, editStay } =
    useReservationBooking(defaults, onCreated, propertyId);

  const { choice, availability } = draft;

  return (
    <ReservationStepForm
      step={step}
      save={save}
      onCancel={step === 'stay' ? onCancel : editStay}
      pending={pending}
      error={error ?? (needsChoice ? { message: t('Choose a room and rate') } : null)}
    >
      <StepHeading step={step} />
      {step === 'stay' ? (
        <>
          <SearchRows propertyId={propertyId} search={draft.search} onSearch={draft.setSearch} />
          {availability.isFetching && !availability.data && <Spinner />}
          <ErrorText error={availability.error} />
          {draft.search.checkOut <= draft.search.checkIn && (
            <p className="text-xs text-muted-foreground">
              {t('reservation-date-order', 'Choose a departure date after arrival.')}
            </p>
          )}
          {availability.data && (
            <Offers
              availability={availability.data}
              roomTypeId={draft.roomTypeId}
              choice={choice}
              onOpen={draft.openRoomType}
              onChoose={draft.setChoice}
            />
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
          companyId={given(defaults.companyId)}
        />
      )}
    </ReservationStepForm>
  );
};

export const ReservationNew = (props: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const [group, setGroup] = useState(false);
  const { property, loading, error } = usePropertyAtOpen();
  const propertyId = given(props.defaults.propertyId) ?? property?.id;

  if (loading) return <Spinner area="lg" />;

  if (!propertyId) {
    return error ? <ErrorText error={error} /> : <NoProperty />;
  }

  return (
    <>
      <div className="px-3 pt-2">
        <RowSwitch
          name="group"
          label={t('Group reservation')}
          icon={FIELD_ICONS.guests}
          checked={group}
          onCheckedChange={setGroup}
        />
      </div>
      {group ? (
        <GroupNew key={propertyId} {...props} propertyId={propertyId} />
      ) : (
        <ReservationWizard key={propertyId} {...props} propertyId={propertyId} />
      )}
    </>
  );
};
