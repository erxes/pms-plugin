import { Button, Collapsible } from 'erxes-ui';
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
  stayDates,
  guest,
  onGuest,
}: {
  propertyId: string;
  roomTypeId: string;
  roomId?: string;
  stayDates: string;
  guest: GuestPick;
  onGuest: (pick: GuestPick) => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  return (
    <>
      <div className="flex flex-col gap-1">
        <GuestField
          label={t('Guest')}
          value={guest}
          onChange={onGuest}
          noneLabel={t('No guest yet')}
        />
        {guest?.kind === 'new' && <NewGuestFields name={guest.name} />}
        <RoomSelect
          key={`${propertyId}:${roomTypeId}:${stayDates}`}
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
            names={{ hold: t('Pending'), confirm: t('Confirmed') }}
            defaultValue="hold"
            hint={t('save-as-hint', 'Pending keeps the room only for the property’s hold time')}
          />
        )}
      </div>
      <Collapsible className="mt-3">
        <Collapsible.Trigger render={<Button variant="ghost" size="sm" />}>
          <Collapsible.TriggerIcon aria-hidden />
          {t('Optional details')}
        </Collapsible.Trigger>
        <Collapsible.Panel keepMounted>
          <div className="space-y-1">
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
          </div>
        </Collapsible.Panel>
      </Collapsible>
    </>
  );
};
