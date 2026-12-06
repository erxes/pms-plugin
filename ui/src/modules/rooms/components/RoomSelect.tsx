import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { NO_ROOM } from '@/rooms/constants/pickers.ts';
import { useRoomOptions } from '@/rooms/hooks/useRoomOptions.ts';
import type { RoomSelectProps } from '@/rooms/types/pickers.ts';

export const RoomSelect = ({
  name = 'roomId',
  propertyId,
  roomTypeId,
  exclude,
  readyOnly,
  noneLabel,
  defaultValue,
  label,
  onChange,
  stay,
  except,
  picked,
}: RoomSelectProps) => {
  const { t } = useTranslation('pms');
  // The room staff chose; dropped once it is no longer offered (another desk took it).
  const [value, setValue] = useState(defaultValue);

  const { pending, ready, ids, names, chosen, empty } = useRoomOptions({
    propertyId,
    roomTypeId,
    exclude,
    readyOnly,
    defaultValue: value,
    stay,
    except,
    picked,
  });

  // While the rooms load, a save keeps the room the form started with.
  const shown = pending ? value : chosen;

  const why = {
    none: t('no-rooms-of-type', 'This room type has no rooms to sell.'),
    booked: t('no-rooms-booked', 'Every room of this type is booked or blocked on these dates.'),
    picked: t('no-rooms-picked', 'The other rooms of this booking took every free room.'),
    'not-ready': t('no-rooms-ready', 'No free room is ready right now.'),
  };

  return (
    <RowSelect
      // A choice another desk took is dropped, so the picker starts over without it.
      key={`${propertyId ?? ''}-${roomTypeId ?? ''}-${shown ?? ''}`}
      label={label ?? t('Room')}
      icon={FIELD_ICONS.room}
      name={name}
      required={!noneLabel}
      options={noneLabel ? [NO_ROOM, ...ids] : ids}
      names={noneLabel ? { ...names, [NO_ROOM]: noneLabel } : names}
      defaultValue={shown ?? (noneLabel ? NO_ROOM : undefined)}
      placeholder={t('Choose a room')}
      loading={pending}
      hint={ready && empty ? why[empty] : undefined}
      onChange={(id) => {
        const roomId = id && id !== NO_ROOM ? id : null;

        setValue(roomId ?? undefined);
        onChange?.(roomId);
      }}
    />
  );
};
