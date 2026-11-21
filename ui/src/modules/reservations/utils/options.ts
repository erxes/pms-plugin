import { text } from '~/lib/form.ts';
import { CHANNELS } from '@/reservations/constants/options.ts';

export const channelOf = (form: FormData) =>
  CHANNELS.find((channel) => channel === text(form, 'channel')) ?? 'direct';

export const namesOf = (items: { id: string; name: string }[]) =>
  Object.fromEntries(items.map((item) => [item.id, item.name]));
