import type { ChannelDetail, ChannelMap, ListingPack } from '@/channels/types/channel.ts';

type RoomMap = ChannelDetail['roomMaps'][number];

type Saved = Pick<ChannelDetail, 'roomMaps' | 'rateMaps'>;

/** What pairing needs of a listing: its room types, and the room types each plan prices. */
interface Priced {
  roomTypes: Pick<ListingPack['roomTypes'][number], 'id' | 'name'>[];
  ratePlans: Pick<ListingPack['ratePlans'][number], 'id' | 'name' | 'roomTypeIds'>[];
}

type RateMap = ChannelDetail['rateMaps'][number];

export interface PlanRow {
  id: string;
  name: string;
  map: RateMap | undefined;
}

export interface MappingRow {
  id: string;
  name: string;
  map: RoomMap | undefined;
  plans: PlanRow[];
}

/** What the form saves for "not sold on the channel". */
export const NOT_SOLD = 'none';

const unmapped = (row: MappingRow) => !row.map || row.plans.some((plan) => !plan.map);

/**
 * Each room type with the plans that price it, as connecting pairs them. Rows with a gap come
 * first, so what still needs a pick is at the top.
 */
export const mappingRows = (pack: Priced, channel: Saved): MappingRow[] => {
  const rows = pack.roomTypes.map((type) => ({
    id: type.id,
    name: type.name,
    map: channel.roomMaps.find((map) => map.roomTypeId === type.id),
    plans: pack.ratePlans
      .filter((plan) => plan.roomTypeIds.includes(type.id))
      .map((plan) => ({
        id: plan.id,
        name: plan.name,
        map: channel.rateMaps.find(
          (map) => map.roomTypeId === type.id && map.ratePlanId === plan.id,
        ),
      })),
  }));

  return [...rows.filter(unmapped), ...rows.filter((row) => !unmapped(row))];
};

const chosen = (form: FormData, name: string) => {
  const value = form.get(name);

  return typeof value === 'string' && value && value !== NOT_SOLD ? value : null;
};

const number = (form: FormData, name: string) => {
  const value = form.get(name);

  return typeof value === 'string' && value ? Number(value) : 0;
};

/** The maps a mapping form holds. A plan counts only while its room type is mapped. */
export const mapsOf = (
  form: FormData,
  rows: MappingRow[],
  names: Map<string, string>,
): Omit<ChannelMap, 'id'> => {
  const roomMaps = rows.flatMap((row) => {
    const externalId = chosen(form, `room:${row.id}`);

    return externalId
      ? [
          {
            roomTypeId: row.id,
            externalId,
            externalName: names.get(externalId) ?? '',
            holdBack: number(form, `hold:${row.id}`),
          },
        ]
      : [];
  });

  const mapped = new Set(roomMaps.map((map) => map.roomTypeId));

  const rateMaps = rows
    .filter((row) => mapped.has(row.id))
    .flatMap((row) =>
      row.plans.flatMap((plan) => {
        const pair = `${row.id}:${plan.id}`;
        const externalId = chosen(form, `plan:${pair}`);

        return externalId
          ? [
              {
                roomTypeId: row.id,
                ratePlanId: plan.id,
                externalId,
                externalName: names.get(externalId) ?? '',
                markupPercent: number(form, `markup:${pair}`),
              },
            ]
          : [];
      }),
    );

  return { roomMaps, rateMaps };
};

/** Whether each Channex room type and rate plan is picked at most once. */
export const pickedOnce = ({ roomMaps, rateMaps }: Omit<ChannelMap, 'id'>) => {
  const picked = [...roomMaps, ...rateMaps].map((map) => map.externalId);

  return new Set(picked).size === picked.length;
};
