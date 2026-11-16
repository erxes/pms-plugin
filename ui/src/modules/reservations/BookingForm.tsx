import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowSelect, RowTextarea } from '~/components/Panel.tsx';
import { RoomSelect, roomOf } from '@/rooms/Pickers.tsx';
import { GuestField, type GuestPick, NewGuestFields, newGuestOf } from '@/guests/GuestField.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { CHANNELS, channelOf } from './options.ts';

const MODES = ['hold', 'confirm'] as const;

const guestsOf = (form: FormData, pick: GuestPick) => {
  if (pick?.kind === 'existing') return [{ customerId: pick.id }];

  if (pick?.kind === 'new') return [newGuestOf(form)];

  return [];
};

export const useBookingOf = () => {
  const { can } = useAccess();
  const canConfirm = can('pms.reservation.confirm');

  return (form: FormData, guest: GuestPick) => ({
    roomId: roomOf(form),
    channel: channelOf(form),
    guests: guestsOf(form, guest),
    specialRequests: text(form, 'specialRequests'),
    notes: text(form, 'notes'),
    hold: true,
    confirm: canConfirm && text(form, 'mode') === 'confirm',
  });
};

export const BookingRows = ({
  propertyId,
  roomTypeId,
  roomId,
  guest,
  onGuest,
}: {
  propertyId: string;
  roomTypeId: string;
  roomId?: string;
  guest: GuestPick;
  onGuest: (pick: GuestPick) => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  return (
    <>
      <PanelSection title={t('Guest and room')} nested>
        <GuestField
          label={t('Guest')}
          value={guest}
          onChange={onGuest}
          noneLabel={t('No guest yet')}
        />
        {guest?.kind === 'new' && <NewGuestFields name={guest.name} />}
        <RoomSelect
          key={roomTypeId}
          label={t('Room')}
          propertyId={propertyId}
          roomTypeId={roomTypeId}
          noneLabel={t('Assign later')}
          defaultValue={roomId}
        />
        {can('pms.reservation.confirm') && (
          <RowSelect
            label={t('Save as')}
            icon={FIELD_ICONS.status}
            name="mode"
            options={MODES}
            names={{ hold: t('Pending, room held'), confirm: t('Confirmed') }}
            defaultValue="hold"
            hint={t('save-as-hint', 'Pending keeps the room only for the property’s hold time')}
          />
        )}
      </PanelSection>
      <PanelSection title={t('Details')} nested>
        <RowSelect
          label={t('Channel')}
          icon={FIELD_ICONS.type}
          name="channel"
          options={CHANNELS}
          defaultValue="direct"
        />
        <RowTextarea
          label={t('Requests')}
          hint={t('requests-hint', 'What the guest asked for, such as a late arrival')}
          icon={FIELD_ICONS.description}
          name="specialRequests"
          rows={2}
        />
        <RowTextarea label={t('Notes')} icon={FIELD_ICONS.note} name="notes" rows={2} />
      </PanelSection>
    </>
  );
};
