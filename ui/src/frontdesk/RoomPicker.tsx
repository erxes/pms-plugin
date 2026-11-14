import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormSelect } from '../components/Forms.tsx';
import { text } from '../lib/form.ts';
import { label as labelOf } from '../lib/format.ts';
import { orpc } from '../orpc.ts';

const READY: string[] = ['vacant_clean', 'inspected'];

const NO_ROOM = 'none';

export const roomOf = (form: FormData) => {
  const id = text(form, 'roomId');

  return id && id !== NO_ROOM ? id : null;
};

export const RoomPicker = ({
  propertyId,
  roomTypeId,
  exclude,
  readyOnly,
  noneLabel,
  label,
}: {
  propertyId: string;
  roomTypeId?: string;
  exclude?: string;
  readyOnly?: boolean;
  noneLabel?: string;
  label: string;
}) => {
  const { t } = useTranslation('pms');

  const rooms = useQuery(
    orpc.room.list.queryOptions({
      input: roomTypeId ? { propertyId, roomTypeId } : { propertyId },
    }),
  );

  const shown = (rooms.data?.items ?? []).filter(
    (room) => room.id !== exclude && (!readyOnly || READY.includes(room.state)),
  );

  const names: Record<string, string> = Object.fromEntries(
    shown.map((room) => [room.id, `${room.number} · ${t(labelOf(room.state))}`]),
  );

  const ids = shown.map((room) => room.id);

  return noneLabel ? (
    <FormSelect
      label={label}
      name="roomId"
      options={[NO_ROOM, ...ids]}
      names={{ ...names, [NO_ROOM]: noneLabel }}
      defaultValue={NO_ROOM}
    />
  ) : (
    <FormSelect label={label} name="roomId" options={ids} names={names} required />
  );
};
