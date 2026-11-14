import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect, FormSheet, FormTextarea, SaveForm } from '../components/Forms.tsx';
import { useAccess } from '../lib/access.tsx';
import type { ReservationDetail } from '../lib/api.ts';
import { int, text } from '../lib/form.ts';
import { toMajor, toMinor } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { CHANNELS, channelOf } from './options.ts';

interface SheetProps {
  reservation: ReservationDetail;
  open: boolean;
  onClose: () => void;
}

const namesOf = (items: { id: string; name: string }[]) => {
  const names: Record<string, string> = {};

  for (const item of items) names[item.id] = item.name;

  return names;
};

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

const StayFields = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <FormInput
        label={t('Check-in')}
        name="checkIn"
        type="date"
        required
        defaultValue={reservation.checkIn}
      />
      <FormInput
        label={t('Check-out')}
        name="checkOut"
        type="date"
        required
        defaultValue={reservation.checkOut}
      />
      <FormInput
        label={t('Adults')}
        name="adults"
        type="number"
        min={1}
        max={50}
        defaultValue={reservation.adults}
      />
      <FormInput
        label={t('Children')}
        name="children"
        type="number"
        min={0}
        max={50}
        defaultValue={reservation.children}
      />
    </>
  );
};

const PlanFields = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { roomTypes, ratePlans } = usePlans(reservation);

  return (
    <>
      <FormSelect
        key={`type-${roomTypes.length}`}
        label={t('Room type')}
        name="roomTypeId"
        options={roomTypes.map((type) => type.id)}
        names={namesOf(roomTypes)}
        defaultValue={reservation.roomTypeId}
      />
      <FormSelect
        key={`plan-${ratePlans.length}`}
        label={t('Rate plan')}
        name="ratePlanId"
        options={ratePlans.map((plan) => plan.id)}
        names={namesOf(ratePlans)}
        defaultValue={reservation.ratePlanId}
      />
      {can('pms.reservation.price_override') && (
        <FormInput
          label={t('Discount')}
          name="discount"
          type="number"
          min={0}
          step="any"
          defaultValue={toMajor(reservation.price.discount, reservation.currency)}
        />
      )}
    </>
  );
};

export const StaySheet = ({ reservation, open, onClose }: SheetProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const modify = useMutation(orpc.reservation.modify.mutationOptions(useAfterChange(onClose)));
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
      ...(override ? { discount: toMinor(text(form, 'discount'), reservation.currency) } : {}),
    });

  return (
    <FormSheet open={open} onClose={onClose} title={t('Change stay')}>
      <SaveForm save={save} error={modify.error} pending={modify.isPending}>
        <div className="grid grid-cols-2 gap-4">
          <StayFields reservation={reservation} />
          <PlanFields reservation={reservation} />
        </div>
        <p className="text-xs text-muted-foreground">
          {t('modify-hint', 'A new room type or new dates may release the assigned room.')}
        </p>
      </SaveForm>
    </FormSheet>
  );
};

const ContactFields = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="grid grid-cols-2 gap-4">
      <FormInput
        label={t('Contact name')}
        name="contactName"
        defaultValue={reservation.contactName}
      />
      <FormInput
        label={t('Contact phone')}
        name="contactPhone"
        type="tel"
        defaultValue={reservation.contactPhone}
      />
      <FormInput
        label={t('Contact email')}
        name="contactEmail"
        type="email"
        defaultValue={reservation.contactEmail}
      />
      <FormSelect
        label={t('Channel')}
        name="channel"
        options={CHANNELS}
        defaultValue={reservation.channel}
      />
      <FormInput label={t('Group name')} name="groupName" defaultValue={reservation.groupName} />
      <FormInput
        label={t('Reference')}
        name="externalReference"
        defaultValue={reservation.externalReference ?? ''}
      />
    </div>
  );
};

export const DetailsSheet = ({ reservation, open, onClose }: SheetProps) => {
  const { t } = useTranslation('pms');
  const modify = useMutation(orpc.reservation.modify.mutationOptions(useAfterChange(onClose)));

  const save = (form: FormData) =>
    modify.mutate({
      id: reservation.id,
      channel: channelOf(form),
      contactName: text(form, 'contactName'),
      contactPhone: text(form, 'contactPhone'),
      contactEmail: text(form, 'contactEmail'),
      groupName: text(form, 'groupName'),
      externalReference: text(form, 'externalReference') || null,
      specialRequests: text(form, 'specialRequests'),
      notes: text(form, 'notes'),
    });

  return (
    <FormSheet open={open} onClose={onClose} title={t('Edit details')}>
      <SaveForm save={save} error={modify.error} pending={modify.isPending}>
        <ContactFields reservation={reservation} />
        <FormTextarea
          label={t('Special requests')}
          name="specialRequests"
          rows={2}
          defaultValue={reservation.specialRequests}
        />
        <FormTextarea label={t('Notes')} name="notes" rows={2} defaultValue={reservation.notes} />
      </SaveForm>
    </FormSheet>
  );
};
