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
}: RoomSelectProps) => {
  const { t } = useTranslation('pms');

  const { rooms, ids, names, chosen } = useRoomOptions({
    propertyId,
    roomTypeId,
    exclude,
    readyOnly,
    defaultValue,
  });

  return (
    <RowSelect
      key={`${propertyId ?? ''}-${roomTypeId ?? ''}`}
      label={label ?? t('Room')}
      icon={FIELD_ICONS.room}
      name={name}
      required={!noneLabel}
      options={noneLabel ? [NO_ROOM, ...ids] : ids}
      names={noneLabel ? { ...names, [NO_ROOM]: noneLabel } : names}
      defaultValue={chosen ?? (noneLabel ? NO_ROOM : undefined)}
      placeholder={t('Choose a room')}
      loading={rooms.isPending}
      hint={rooms.data && !ids.length ? t('no-rooms-free', 'No room fits right now.') : undefined}
      onChange={(id) => onChange?.(id && id !== NO_ROOM ? id : null)}
    />
  );
};
