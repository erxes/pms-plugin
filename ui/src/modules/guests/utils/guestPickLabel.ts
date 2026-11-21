import type { GuestPick } from '@/guests/types/picker.ts';

export const guestPickLabel = (pick: GuestPick, newGuest: string) => {
  if (pick?.kind === 'existing') return pick.name;

  if (pick?.kind === 'new') return [newGuest, pick.name].filter(Boolean).join(': ');

  return '';
};
