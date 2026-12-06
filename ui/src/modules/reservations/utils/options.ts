import { text } from '~/lib/form.ts';
import { CHANNELS } from '@/reservations/constants/options.ts';

export const channelOf = (form: FormData) =>
  CHANNELS.find((channel) => channel === text(form, 'channel')) ?? 'direct';

export const namesOf = (items: { id: string; name: string }[]) =>
  Object.fromEntries(items.map((item) => [item.id, item.name]));

/**
 * The room types a changed stay can move to: those with a room left for the new dates, counted
 * without the reservation itself, and always its own type, which the server lets it keep. Before
 * the count arrives, every type.
 */
export const typesWithRoomOf = <T extends { id: string }>(
  types: T[],
  items: { roomType: { id: string }; available: number }[] | undefined,
  ownTypeId: string,
) =>
  items
    ? types.filter(
        (type) =>
          type.id === ownTypeId ||
          items.some((item) => item.roomType.id === type.id && item.available > 0),
      )
    : types;
