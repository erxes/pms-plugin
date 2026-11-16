import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { RowSelect } from '../components/Panel.tsx';
import { FIELD_ICONS } from '../lib/fieldIcons.ts';
import { text } from '../lib/form.ts';
import { label as labelOf } from '../lib/format.ts';
import { useProperty } from '../lib/property.tsx';
import { orpc } from '../orpc.ts';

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
  const { properties } = useProperty();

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
}: {
  propertyId?: string;
  roomTypeId?: string;
  exclude?: string;
  readyOnly?: boolean;
  noneLabel?: string;
  defaultValue?: string;
  label?: string;
}) => {
  const { t } = useTranslation('pms');
  const rooms = useQuery(orpc.room.list.queryOptions({ input: { propertyId, roomTypeId } }));

  const shown = (rooms.data?.items ?? []).filter(
    (room) => room.id !== exclude && (!readyOnly || READY.includes(room.state)),
  );

  const ids = shown.map((room) => room.id);

  const names: Record<string, string> = Object.fromEntries(
    shown.map((room) => {
      const name = `${room.number} · ${t(labelOf(room.state))}`;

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
    />
  );
};
