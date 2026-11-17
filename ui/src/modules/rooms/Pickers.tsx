import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { useLabel } from '~/lib/format.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';

const READY: string[] = ['vacant_clean', 'inspected'];

const NO_ROOM = 'none';

export const roomOf = (form: FormData) => {
  const id = text(form, 'roomId');

  return id && id !== NO_ROOM ? id : null;
};

export const PropertyRow = ({
  value,
  onChange,
}: {
  value?: string;
  onChange?: (id: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const { properties, loading } = useProperty();
  const [only] = properties.length === 1 ? properties : [];

  if (only) return <input type="hidden" name="propertyId" value={only.id} />;

  return (
    <RowSelect
      key={`${value ?? ''}-${properties.length}`}
      label={t('Property')}
      icon={FIELD_ICONS.property}
      name="propertyId"
      required
      options={properties.map((property) => property.id)}
      names={Object.fromEntries(properties.map((property) => [property.id, property.name]))}
      defaultValue={value}
      loading={loading}
      onChange={onChange}
    />
  );
};

export const RoomSelect = ({
  propertyId,
  roomTypeId,
  exclude,
  readyOnly,
  noneLabel,
  defaultValue,
  label,
  onChange,
}: {
  onChange?: (roomId: string | null) => void;
  propertyId?: string;
  roomTypeId?: string;
  exclude?: string;
  readyOnly?: boolean;
  noneLabel?: string;
  defaultValue?: string;
  label?: string;
}) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const rooms = useQuery(orpc.room.list.queryOptions({ input: { propertyId, roomTypeId } }));

  const shown = (rooms.data?.items ?? []).filter(
    (room) => room.id !== exclude && (!readyOnly || READY.includes(room.state)),
  );

  const ids = shown.map((room) => room.id);

  const names: Record<string, string> = Object.fromEntries(
    shown.map((room) => {
      const name = `${room.number} · ${valueName(room.state)}`;

      return [room.id, propertyId ? name : `${room.propertyName} · ${name}`];
    }),
  );

  const chosen = defaultValue && ids.includes(defaultValue) ? defaultValue : undefined;

  return (
    <RowSelect
      key={`${propertyId ?? ''}-${roomTypeId ?? ''}-${ids.length}`}
      label={label ?? t('Room')}
      icon={FIELD_ICONS.room}
      name="roomId"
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
