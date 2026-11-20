import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { RowRange } from '~/components/DateRows.tsx';
import { PanelForm, RowInput, RowSelect, RowTextarea } from '~/components/Panel.tsx';
import { RoomSelect } from '@/rooms/Pickers.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { ReservationDetail } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, int, text } from '~/lib/form.ts';
import { fromAmountInput, toAmountInput } from 'erxes-ui';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { CHANNELS, channelOf } from './options.ts';
import { Hint, WaiveFee } from './Terms.tsx';

interface FormProps {
  reservation: ReservationDetail;
  done: () => void;
}

const namesOf = (items: { id: string; name: string }[]) =>
  Object.fromEntries(items.map((item) => [item.id, item.name]));

const usePlans = (reservation: ReservationDetail) => {
  const input = { propertyId: reservation.propertyId };
  const types = useQuery(orpc.roomType.list.queryOptions({ input }));
  const plans = useQuery(orpc.ratePlan.list.queryOptions({ input }));

  const roomTypes = (types.data?.items ?? []).filter(
    (type) => type.status === 'active' || type.id === reservation.roomTypeId,
  );

  const ratePlans = (plans.data?.items ?? []).filter(
    (plan) => plan.status === 'active' || plan.id === reservation.ratePlanId,
  );

  return { roomTypes, ratePlans, loading: types.isPending || plans.isPending };
};

const StayRows = ({ reservation }: { reservation: ReservationDetail }) => {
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
      />
      <RowInput
        {...people}
        label={t('Adults')}
        name="adults"
        min={1}
        defaultValue={reservation.adults}
      />
      <RowInput
        {...people}
        label={t('Children')}
        name="children"
        min={0}
        defaultValue={reservation.children}
      />
    </>
  );
};

const PlanRows = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { roomTypes, ratePlans, loading } = usePlans(reservation);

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
  const modify = useMutation(orpc.reservation.modify.mutationOptions(useAfterChange(done)));
  const override = can('pms.reservation.price_override');

  const save = (form: FormData) =>
    modify.mutate({
      id: reservation.id,
      checkIn: text(form, 'checkIn'),
      checkOut: text(form, 'checkOut'),
      adults: Math.max(int(form, 'adults'), 1),
      children: Math.max(int(form, 'children'), 0),
      roomTypeId: text(form, 'roomTypeId') || reservation.roomTypeId,
      ratePlanId: text(form, 'ratePlanId') || reservation.ratePlanId,
      waiveFee: checked(form, 'waiveFee'),
      ...(override
        ? { discount: fromAmountInput(text(form, 'discount'), reservation.currency) }
        : {}),
    });

  return (
    <PanelForm save={save} onCancel={done} pending={modify.isPending} error={modify.error}>
      <StayRows reservation={reservation} />
      <PlanRows reservation={reservation} />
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
    </PanelForm>
  );
};

export const DetailsForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const modify = useMutation(orpc.reservation.modify.mutationOptions(useAfterChange(done)));

  const save = (form: FormData) =>
    modify.mutate({
      id: reservation.id,
      channel: channelOf(form),
      groupName: text(form, 'groupName'),
      externalReference: text(form, 'externalReference') || null,
      specialRequests: text(form, 'specialRequests'),
      notes: text(form, 'notes'),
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
      <RowTextarea
        label={t('Notes')}
        icon={FIELD_ICONS.note}
        name="notes"
        rows={2}
        defaultValue={reservation.notes}
      />
    </PanelForm>
  );
};

export const RoomForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const assign = useMutation(orpc.reservation.assignRoom.mutationOptions(useAfterChange(done)));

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
      />
    </PanelForm>
  );
};

export const CancelForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const cancel = useMutation(orpc.reservation.cancel.mutationOptions(useAfterChange(done)));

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
  const noShow = useMutation(orpc.reservation.noShow.mutationOptions(useAfterChange(done)));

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
