import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { GuestName } from '../components/Cells.tsx';
import { FormInput, FormSheet, SaveForm } from '../components/Forms.tsx';
import { text } from '../lib/form.ts';
import { addDays } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import type { Guest } from './board.ts';
import { RoomPicker, roomOf } from './RoomPicker.tsx';

const MoveForm = ({
  propertyId,
  guest,
  onClose,
}: {
  propertyId: string;
  guest: Guest;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const move = useMutation(orpc.stay.move.mutationOptions(useAfterChange(onClose)));

  const save = (form: FormData) =>
    move.mutate({ id: guest.stayId, roomId: roomOf(form) ?? '', reason: text(form, 'reason') });

  return (
    <SaveForm save={save} error={move.error} pending={move.isPending} submit={t('Move')}>
      <p className="text-sm">
        <GuestName name={guest.guestName} />
        {` · ${t('Room')} ${guest.roomNumber ?? ''}`}
      </p>
      <RoomPicker
        label={t('New room')}
        propertyId={propertyId}
        exclude={guest.roomId ?? undefined}
        readyOnly
      />
      <FormInput label={t('Reason')} name="reason" />
    </SaveForm>
  );
};

export const MoveSheet = ({
  propertyId,
  guest,
  onClose,
}: {
  propertyId: string;
  guest: Guest | null;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={guest !== null} onClose={onClose} title={t('Move room')}>
      {guest && <MoveForm propertyId={propertyId} guest={guest} onClose={onClose} />}
    </FormSheet>
  );
};

const ExtendForm = ({ guest, onClose }: { guest: Guest; onClose: () => void }) => {
  const { t } = useTranslation('pms');
  const extend = useMutation(orpc.stay.extend.mutationOptions(useAfterChange(onClose)));
  const earliest = addDays(guest.checkOut, 1);

  return (
    <SaveForm
      save={(form) => extend.mutate({ id: guest.stayId, checkOut: text(form, 'checkOut') })}
      error={extend.error}
      pending={extend.isPending}
      submit={t('Extend')}
    >
      <p className="text-sm">
        <GuestName name={guest.guestName} />
        {` · ${guest.number}`}
      </p>
      <FormInput
        label={t('New check-out date')}
        name="checkOut"
        type="date"
        required
        min={earliest}
        defaultValue={earliest}
      />
    </SaveForm>
  );
};

export const ExtendSheet = ({ guest, onClose }: { guest: Guest | null; onClose: () => void }) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={guest !== null} onClose={onClose} title={t('Extend stay')}>
      {guest && <ExtendForm guest={guest} onClose={onClose} />}
    </FormSheet>
  );
};
