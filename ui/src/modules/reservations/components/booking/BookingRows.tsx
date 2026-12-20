import { Button, Collapsible } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowSelect, RowTextarea } from '~/components/Panel.tsx';
import { RoomSelect } from '@/rooms/components/RoomSelect.tsx';
import { GuestField } from '@/guests/GuestField.tsx';
import { NewGuestFields } from '@/guests/components/NewGuestFields.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { CHANNELS, MODES } from '@/reservations/constants/options.ts';
import type { BookingRowsProps } from '@/reservations/types/booking.ts';

export const BookingRows = ({
  propertyId,
  roomTypeId,
  roomId,
  stay,
  guest,
  onGuest,
}: BookingRowsProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  return (
    <>
      <div className="flex flex-col gap-3">
        <GuestField
          label={t('Guest')}
          value={guest}
          onChange={onGuest}
          noneLabel={t('No guest yet')}
        />
        {guest?.kind === 'new' && <NewGuestFields name={guest.name} />}
        <RoomSelect
          key={`${propertyId}:${roomTypeId}:${stay.checkIn}:${stay.checkOut}`}
          label={t('Room')}
          propertyId={propertyId}
          roomTypeId={roomTypeId}
          stay={stay}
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
            defaultValue="confirm"
            hint={t('save-as-hint', 'Pending keeps the room only for the property’s hold time')}
          />
        )}
      </div>
      <div className="border-t pt-2">
        <Collapsible>
          <Collapsible.Trigger render={<Button variant="ghost" size="sm" />}>
            <Collapsible.TriggerIcon aria-hidden />
            {t('Optional details')}
          </Collapsible.Trigger>
          <Collapsible.Panel keepMounted>
            <div className="flex flex-col gap-3 pt-2">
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
      </div>
    </>
  );
};
