import { roomOf } from '@/rooms/utils/roomOf.ts';
import { type GuestPick } from '@/guests/types/picker.ts';
import { newGuestOf } from '@/guests/utils/newGuestOf.ts';
import { useAccess } from '~/lib/access.tsx';
import { optional, text } from '~/lib/form.ts';
import { channelOf } from '@/reservations/utils/options.ts';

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
    companyId: optional(form, 'companyId') ?? null,
    guests: guestsOf(form, guest),
    specialRequests: text(form, 'specialRequests'),
    notes: text(form, 'notes'),
    hold: true,
    confirm: canConfirm && text(form, 'mode') === 'confirm',
  });
};
