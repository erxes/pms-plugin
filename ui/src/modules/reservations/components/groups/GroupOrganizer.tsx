import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GuestField } from '@/guests/GuestField.tsx';
import type { GuestPick } from '@/guests/types/picker.ts';
import { ErrorText } from '~/components/Page.tsx';
import { orpc } from '~/orpc.ts';
import { GuestPickFields } from './RoomingGuest.tsx';

export const ORGANIZER = 'organizer';

/**
 * The contact who books for the group: the booker of every room, never a room's guest. It starts
 * as the customer the page was opened for, if any.
 */
export const GroupOrganizer = ({ customerId }: { customerId?: string }) => {
  const { t } = useTranslation('pms');
  const [picked, setPicked] = useState<GuestPick | undefined>(undefined);

  const booker = useQuery({
    ...orpc.guest.get.queryOptions({ input: { customerId: customerId ?? '' } }),
    enabled: customerId !== undefined,
  });

  // The customer counts only once the field can name them, so the form never sends a contact
  // staff cannot see.
  const fallback: GuestPick =
    customerId && booker.data ? { kind: 'existing', id: customerId, name: booker.data.name } : null;

  const organizer = picked === undefined ? fallback : picked;
  const loading = picked === undefined && customerId !== undefined && booker.isPending;

  return (
    <>
      <GuestField
        label={t('Organizer')}
        value={organizer}
        onChange={setPicked}
        noneLabel={t('group-no-organizer', 'No organizer')}
        placeholder={loading ? t('Loading…') : undefined}
      />
      {picked === undefined && <ErrorText error={booker.error} />}
      <GuestPickFields prefix={ORGANIZER} guest={organizer} />
    </>
  );
};
