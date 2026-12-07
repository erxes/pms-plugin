import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailSection, PanelForm, RowInput, RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { ChannelProducts } from '@/channels/types/channel.ts';
import {
  NOT_SOLD,
  type MappingRow,
  type PlanRow,
  mapsOf,
  pickedOnce,
} from '@/channels/utils/mappingRows.ts';

/** One PMS plan on the Channex room its room type is paired with. */
const PlanRows = ({
  row,
  plan,
  room,
  products,
  names,
}: {
  row: MappingRow;
  plan: PlanRow;
  room: string;
  products: ChannelProducts;
  names: Record<string, string>;
}) => {
  const { t } = useTranslation('pms');
  const pair = `${row.id}:${plan.id}`;

  const options = products.ratePlans
    .filter((remote) => !remote.roomTypeExternalId || remote.roomTypeExternalId === room)
    .map((remote) => remote.externalId);

  const saved = plan.map?.externalId;

  return (
    <>
      <RowSelect
        key={room}
        label={plan.name}
        icon={FIELD_ICONS.ratePlan}
        name={`plan:${pair}`}
        options={[NOT_SOLD, ...options]}
        names={names}
        defaultValue={saved && options.includes(saved) ? saved : NOT_SOLD}
      />
      <RowInput
        label={t('Markup')}
        icon={FIELD_ICONS.percent}
        name={`markup:${pair}`}
        type="number"
        step="0.1"
        min={-99}
        max={300}
        unit="%"
        defaultValue={plan.map?.markupPercent ?? 0}
        hint={t('markup-hint', 'Added to your price on the OTAs: 15 sells a 100 night at 115.')}
      />
    </>
  );
};

/** A PMS room type, the Channex room type it sells as, and its plans under that. */
const RoomRows = ({
  row,
  room,
  taken,
  products,
  names,
  onRoom,
}: {
  row: MappingRow;
  room: string;
  taken: Set<string>;
  products: ChannelProducts;
  names: Record<string, string>;
  onRoom: (room: string) => void;
}) => {
  const { t } = useTranslation('pms');

  const options = products.roomTypes
    .map((remote) => remote.externalId)
    .filter((externalId) => externalId === room || !taken.has(externalId));

  return (
    <DetailSection title={row.name} icon={FIELD_ICONS.roomType}>
      <RowSelect
        label={t('Channex room')}
        icon={FIELD_ICONS.roomType}
        name={`room:${row.id}`}
        options={[NOT_SOLD, ...options]}
        names={names}
        defaultValue={room}
        onChange={onRoom}
      />
      {room !== NOT_SOLD && (
        <>
          <RowInput
            label={t('Held back')}
            icon={FIELD_ICONS.room}
            name={`hold:${row.id}`}
            type="number"
            min={0}
            max={1000}
            unit={t('rooms')}
            defaultValue={row.map?.holdBack ?? 0}
            hint={t('hold-back-hint', 'Rooms the OTAs never get, kept for direct guests.')}
          />
          {row.plans.map((plan) => (
            <PlanRows
              key={plan.id}
              row={row}
              plan={plan}
              room={room}
              products={products}
              names={names}
            />
          ))}
        </>
      )}
    </DetailSection>
  );
};

/** Pairs each PMS room type and rate plan with the Channex one it sells as. */
export const MappingForm = ({
  channelId,
  rows,
  products,
  readOnly,
}: {
  channelId: string;
  rows: MappingRow[];
  products: ChannelProducts;
  readOnly: boolean;
}) => {
  const { t } = useTranslation('pms');

  const [rooms, setRooms] = useState(() =>
    Object.fromEntries(rows.map((row) => [row.id, row.map?.externalId ?? NOT_SOLD])),
  );

  const [twice, setTwice] = useState(false);
  const map = useMutation(orpc.channel.map.mutationOptions(useAfterSave()));
  const remote = [...products.roomTypes, ...products.ratePlans];
  const lookup = new Map(remote.map((product) => [product.externalId, product.name]));
  const names = { [NOT_SOLD]: t('Not sold'), ...Object.fromEntries(lookup) };

  const save = (form: FormData) => {
    const maps = mapsOf(form, rows, lookup);
    const once = pickedOnce(maps);

    setTwice(!once);

    return once ? map.mutateAsync({ id: channelId, ...maps }) : undefined;
  };

  return (
    <PanelForm
      save={save}
      pending={map.isPending}
      error={
        map.error ??
        (twice ? { message: t('mapping-twice', 'Pick each Channex rate once.') } : null)
      }
      readOnly={readOnly}
    >
      {rows.map((row) => (
        <RoomRows
          key={row.id}
          row={row}
          room={rooms[row.id] ?? NOT_SOLD}
          taken={
            new Set(Object.entries(rooms).flatMap(([id, room]) => (id === row.id ? [] : [room])))
          }
          products={products}
          names={names}
          onRoom={(room) => setRooms({ ...rooms, [row.id]: room || NOT_SOLD })}
        />
      ))}
    </PanelForm>
  );
};
