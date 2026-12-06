import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowSelect } from '~/components/Panel.tsx';
import { useErrorText } from '~/lib/errors.ts';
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
  const errorText = useErrorText();
  // The room staff chose; dropped once it is no longer offered (another desk took it).
  const [value, setValue] = useState(defaultValue);
  // The number of the room dropped that way, to say so until staff choose again.
  const [lost, setLost] = useState<string>();

  const { pending, ready, datesWrong, error, ids, names, numbers, chosen, empty } = useRoomOptions({
    propertyId,
    roomTypeId,
    exclude,
    readyOnly,
    defaultValue: value,
    stay,
    except,
    picked,
  });

  // Until the offer is known, a save keeps the room the form has.
  const shown = ready ? chosen : value;
  const dropped = ready && value && !chosen ? value : undefined;

  // A room no longer offered is let go, and the picker says which one until staff choose again.
  if (dropped) {
    setValue(undefined);
    setLost(numbers[dropped] ?? dropped);
  }

  // The form is told too, so its draft does not save a room the picker no longer shows.
  const told = useRef<string>(undefined);

  useEffect(() => {
    if (!lost || told.current === lost) return;

    told.current = lost;
    onChange?.(null);
  }, [lost, onChange]);

  const why = {
    none: t('no-rooms-of-type', 'This room type has no rooms to sell.'),
    booked: t('no-rooms-booked', 'Every room of this type is booked or blocked on these dates.'),
    picked: t('no-rooms-picked', 'The other rooms of this booking took every free room.'),
    'not-ready': t('no-rooms-ready', 'No free room is ready right now.'),
  };

  const hint = (() => {
    if (datesWrong) return t('rooms-need-dates', 'Set the dates to see free rooms.');

    if (error) return errorText(error);

    if (lost)
      return t('room-lost', 'Room {{room}} is no longer offered for this stay. Choose another.', {
        room: lost,
      });

    return ready && empty ? why[empty] : undefined;
  })();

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
      hint={hint}
      onChange={(id) => {
        const roomId = id && id !== NO_ROOM ? id : null;

        told.current = undefined;
        setLost(undefined);
        setValue(roomId ?? undefined);
        onChange?.(roomId);
      }}
    />
  );
};
