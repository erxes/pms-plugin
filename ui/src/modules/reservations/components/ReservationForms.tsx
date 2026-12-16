import { ApprovalNeeded, useAttempt } from '@/approvals/components/ApprovalNeeded.tsx';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { RowRange } from '~/components/DateRows.tsx';
import { PanelForm, RowInput, RowSelect, RowTextarea } from '~/components/Panel.tsx';
import { RoomSelect } from '@/rooms/components/RoomSelect.tsx';
import { useLostRoom } from '@/rooms/hooks/useLostRoom.ts';
import { useAccess } from '~/lib/access.tsx';
import type { ReservationDetail } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, int, text } from '~/lib/form.ts';
import { fromAmountInput, toAmountInput } from 'erxes-ui';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { CHANNELS } from '@/reservations/constants/options.ts';
import { channelOf, namesOf } from '@/reservations/utils/options.ts';
import { CompanyRow } from './CompanyRow.tsx';
import { Hint, WaiveFee } from './Terms.tsx';
import type { FormProps, StayDraft } from '@/reservations/types/changes.ts';
import { usePlans } from '@/reservations/hooks/useReservationPlans.ts';

const StayRows = ({
  reservation,
  onChange,
}: {
  reservation: ReservationDetail;
  onChange: (change: Partial<StayDraft>) => void;
}) => {
  const { t } = useTranslation('pms');
  const people = { icon: FIELD_ICONS.occupancy, type: 'number', max: 50 };

  return (
    <>
      <RowRange
        label={t('Dates')}
        nights
        icon={FIELD_ICONS.date}
        names={['checkIn', 'checkOut']}
        required
        defaultValue={{ from: reservation.checkIn, to: reservation.checkOut }}
        onChange={onChange}
      />
      <RowInput
        {...people}
        label={t('Adults')}
        name="adults"
        min={1}
        defaultValue={reservation.adults}
        onChange={(event) => onChange({ adults: Math.max(Number(event.target.value), 1) })}
      />
      <RowInput
        {...people}
        label={t('Children')}
        name="children"
        min={0}
        defaultValue={reservation.children}
        onChange={(event) => onChange({ children: Math.max(Number(event.target.value), 0) })}
      />
    </>
  );
};

const PlanRows = ({ reservation, stay }: { reservation: ReservationDetail; stay: StayDraft }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { roomTypes, ratePlans, loading } = usePlans(reservation, stay);

  return (
    <>
      <RowSelect
        label={t('Room type')}
        icon={FIELD_ICONS.roomType}
        name="roomTypeId"
        options={roomTypes.map((type) => type.id)}
        names={namesOf(roomTypes)}
        defaultValue={reservation.roomTypeId}
        loading={loading}
        hint={
          roomTypes.length
            ? undefined
            : t('no-room-type-left', 'No room type has rooms left for these dates and guests.')
        }
      />
      <RowSelect
        label={t('Rate plan')}
        icon={FIELD_ICONS.ratePlan}
        name="ratePlanId"
        options={ratePlans.map((plan) => plan.id)}
        names={namesOf(ratePlans)}
        defaultValue={reservation.ratePlanId}
        loading={loading}
      />
      {can('pms.reservation.price_override') && (
        <RowInput
          label={t('Discount')}
          icon={FIELD_ICONS.percent}
          name="discount"
          type="number"
          min={0}
          step="any"
          defaultValue={toAmountInput(reservation.price.discount, reservation.currency)}
        />
      )}
    </>
  );
};

export const StayForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const modify = useMutation(orpc.reservation.modify.mutationOptions(useAfterSave(done)));
  const override = can('pms.reservation.price_override');

  const [stay, setStay] = useState<StayDraft>({
    from: reservation.checkIn,
    to: reservation.checkOut,
    adults: reservation.adults,
    children: reservation.children,
  });

  const change = (next: Partial<StayDraft>) => setStay((current) => ({ ...current, ...next }));
  const { attempt, tried } = useAttempt();

  const save = (form: FormData) => {
    const discount = override
      ? fromAmountInput(text(form, 'discount'), reservation.currency)
      : undefined;

    // Approving a bigger discount sets only the discount: the other changes are made again.
    if (discount !== undefined) {
      tried({ type: 'reservation.discount', reservationId: reservation.id, discount });
    }

    return modify.mutateAsync({
      id: reservation.id,
      checkIn: text(form, 'checkIn'),
      checkOut: text(form, 'checkOut'),
      adults: Math.max(int(form, 'adults'), 1),
      children: Math.max(int(form, 'children'), 0),
      roomTypeId: text(form, 'roomTypeId') || reservation.roomTypeId,
      ratePlanId: text(form, 'ratePlanId') || reservation.ratePlanId,
      waiveFee: checked(form, 'waiveFee'),
      ...(discount === undefined ? {} : { discount }),
    });
  };

  return (
    <PanelForm save={save} onCancel={done} pending={modify.isPending} error={modify.error}>
      <StayRows reservation={reservation} onChange={change} />
      <PlanRows reservation={reservation} stay={stay} />
      <Hint>{t('modify-hint', 'A new room type or new dates may release the assigned room.')}</Hint>
      {reservation.status === 'confirmed' && (
        <>
          <Hint>
            {t(
              'shorten-fee-hint',
              'Fewer nights are charged a fee by the cancellation policy, as cancelling them would be.',
            )}
          </Hint>
          <WaiveFee />
        </>
      )}
      <ApprovalNeeded
        error={modify.error}
        attempt={attempt}
        propertyId={reservation.propertyId}
        done={done}
      />
    </PanelForm>
  );
};

export const DetailsForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const modify = useMutation(orpc.reservation.modify.mutationOptions(useAfterSave(done)));

  const save = (form: FormData) =>
    modify.mutateAsync({
      id: reservation.id,
      channel: channelOf(form),
      groupName: text(form, 'groupName'),
      companyId: text(form, 'companyId') || null,
      externalReference: text(form, 'externalReference') || null,
      specialRequests: text(form, 'specialRequests'),
    });

  return (
    <PanelForm save={save} onCancel={done} pending={modify.isPending} error={modify.error}>
      <RowSelect
        label={t('Channel')}
        icon={FIELD_ICONS.type}
        name="channel"
        options={CHANNELS}
        defaultValue={reservation.channel}
      />
      <RowInput
        label={t('Group name')}
        icon={FIELD_ICONS.guests}
        name="groupName"
        defaultValue={reservation.groupName}
      />
      <CompanyRow initial={reservation.companyId} />
      <RowInput
        label={t('Reference')}
        icon={FIELD_ICONS.code}
        name="externalReference"
        defaultValue={reservation.externalReference ?? ''}
      />
      <RowTextarea
        label={t('Requests')}
        icon={FIELD_ICONS.description}
        name="specialRequests"
        rows={2}
        defaultValue={reservation.specialRequests}
      />
    </PanelForm>
  );
};

export const RoomForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');

  const assign = useMutation(
    orpc.reservation.assignRoom.mutationOptions({ ...useAfterSave(done), ...useLostRoom() }),
  );

  return (
    <PanelForm
      save={(form) => assign.mutate({ id: reservation.id, roomId: text(form, 'roomId') })}
      onCancel={done}
      pending={assign.isPending}
      error={assign.error}
      submit={t('Assign room')}
    >
      <RoomSelect
        label={t('Room')}
        propertyId={reservation.propertyId}
        roomTypeId={reservation.roomTypeId}
        defaultValue={reservation.roomId ?? undefined}
        stay={reservation}
        except={[reservation.id]}
      />
    </PanelForm>
  );
};

export const CancelForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const cancel = useMutation(orpc.reservation.cancel.mutationOptions(useAfterSave(done)));

  const save = (form: FormData) =>
    cancel.mutate({
      id: reservation.id,
      reason: text(form, 'reason'),
      waiveFee: checked(form, 'waiveFee'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={cancel.isPending}
      error={cancel.error}
      submit={t('Cancel reservation')}
    >
      {reservation.status === 'confirmed' && (
        <Hint>
          {t('cancel-fee-hint', 'A cancellation fee may be charged by the cancellation policy.')}
        </Hint>
      )}
      <WaiveFee />
      <RowTextarea label={t('Reason')} icon={FIELD_ICONS.note} name="reason" required rows={3} />
    </PanelForm>
  );
};

export const NoShowForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const noShow = useMutation(orpc.reservation.noShow.mutationOptions(useAfterSave(done)));

  return (
    <PanelForm
      save={(form) => noShow.mutate({ id: reservation.id, waiveFee: checked(form, 'waiveFee') })}
      onCancel={done}
      pending={noShow.isPending}
      error={noShow.error}
      submit={t('Mark no-show')}
    >
      <Hint>
        {t('no-show-hint', 'The room is released and the no-show fee goes on the folio.')}
      </Hint>
      <WaiveFee />
    </PanelForm>
  );
};
