import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GuestField } from '@/guests/GuestField.tsx';
import { NewGuestFields } from '@/guests/components/NewGuestFields.tsx';
import type { GuestPick } from '@/guests/types/picker.ts';

/** The fields `roomingGuestOf` reads for a picked guest: the contact, or a new one's details. */
export const GuestPickFields = ({ prefix, guest }: { prefix: string; guest: GuestPick }) => (
  <>
    <input
      type="hidden"
      name={`${prefix}customerId`}
      value={guest?.kind === 'existing' ? guest.id : ''}
    />
    {guest?.kind === 'new' && <NewGuestFields name={guest.name} prefix={prefix} />}
  </>
);

export const RoomingGuest = ({ prefix, initial }: { prefix: string; initial?: GuestPick }) => {
  const { t } = useTranslation('pms');
  const [guest, setGuest] = useState<GuestPick>(initial ?? null);

  return (
    <>
      <GuestField
        label={t('Guest')}
        value={guest}
        onChange={setGuest}
        noneLabel={t('No guest yet')}
      />
      <GuestPickFields prefix={prefix} guest={guest} />
    </>
  );
};
