import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { FormInput, FormSelect, FormTextarea, SaveForm } from '../components/Forms.tsx';
import type { ActiveProperty } from '../components/Page.tsx';
import { GuestField, type GuestPick, NewGuestName } from '../guests/GuestField.tsx';
import { useAccess } from '../lib/access.tsx';
import { text } from '../lib/form.ts';
import { label } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import type { Choice, Search } from './Offers.tsx';
import { ANY_ROOM, CHANNELS, channelOf, roomOf } from './options.ts';

const MODES = ['hold', 'confirm'] as const;

const guestsOf = (form: FormData, pick: GuestPick) => {
  if (pick?.kind === 'existing') return [{ guestId: pick.id }];

  if (pick?.kind === 'new') {
    return [{ firstName: text(form, 'firstName'), lastName: text(form, 'lastName') }];
  }

  return [];
};

const RoomSelect = ({ propertyId, roomTypeId }: { propertyId: string; roomTypeId: string }) => {
  const { t } = useTranslation('pms');
  const rooms = useQuery(orpc.room.list.queryOptions({ input: { propertyId, roomTypeId } }));
  const items = rooms.data?.items ?? [];

  const names: Record<string, string> = { [ANY_ROOM]: t('Assign later') };

  for (const room of items) names[room.id] = `${room.number} · ${t(label(room.state))}`;

  return (
    <FormSelect
      key={items.length}
      label={t('Room')}
      name="roomId"
      options={[ANY_ROOM, ...items.map((room) => room.id)]}
      names={names}
      defaultValue={ANY_ROOM}
    />
  );
};

const Contact = ({ guest, onGuest }: { guest: GuestPick; onGuest: (pick: GuestPick) => void }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="col-span-2">
        <GuestField
          label={t('Guest')}
          value={guest}
          onChange={onGuest}
          noneLabel={t('No guest yet')}
        />
      </div>
      {guest?.kind === 'new' && <NewGuestName name={guest.name} />}
      <FormInput label={t('Contact name')} name="contactName" />
      <FormInput label={t('Contact phone')} name="contactPhone" type="tel" />
      <FormInput label={t('Contact email')} name="contactEmail" type="email" />
      <FormSelect label={t('Channel')} name="channel" options={CHANNELS} defaultValue="direct" />
    </div>
  );
};

export const BookingForm = ({
  property,
  search,
  choice,
  onClose,
}: {
  property: ActiveProperty;
  search: Search;
  choice: Choice;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const navigate = useNavigate();
  const after = useAfterChange(onClose);
  const canConfirm = can('pms.reservation.confirm');
  const [guest, setGuest] = useState<GuestPick>(null);

  const create = useMutation(
    orpc.reservation.create.mutationOptions({
      ...after,
      onSuccess: (reservation) => {
        after.onSuccess();
        void navigate(`/pms/reservations/${reservation.id}`);
      },
    }),
  );

  const save = (form: FormData) =>
    create.mutate({
      propertyId: property.id,
      ...choice,
      ...search,
      roomId: roomOf(form),
      channel: channelOf(form),
      contactName: text(form, 'contactName'),
      contactPhone: text(form, 'contactPhone'),
      contactEmail: text(form, 'contactEmail'),
      guests: guestsOf(form, guest),
      specialRequests: text(form, 'specialRequests'),
      notes: text(form, 'notes'),
      hold: true,
      confirm: canConfirm && text(form, 'mode') === 'confirm',
    });

  return (
    <SaveForm
      save={save}
      error={create.error}
      pending={create.isPending}
      submit={t('Create reservation')}
    >
      <RoomSelect propertyId={property.id} roomTypeId={choice.roomTypeId} />
      <Contact guest={guest} onGuest={setGuest} />
      <FormTextarea label={t('Special requests')} name="specialRequests" rows={2} />
      <FormTextarea label={t('Notes')} name="notes" rows={2} />
      {canConfirm && (
        <FormSelect
          label={t('Save as')}
          name="mode"
          options={MODES}
          names={{ hold: t('Pending, room held'), confirm: t('Confirmed') }}
          defaultValue="hold"
        />
      )}
    </SaveForm>
  );
};
