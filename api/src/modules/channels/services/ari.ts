import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import {
  type ARI_KINDS,
  type AriValue,
  type CONNECTION_STATUSES,
  channelAri,
  channelRateMaps,
  channelRoomMaps,
} from '#/db/schema/channels.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { ratePlans, rates } from '#/db/schema/rates.ts';
import { addDays, nightsOf } from '#/lib/dates.ts';
import { inOrder } from '#/lib/sequence.ts';
import { type RoomTypeRow, roomTypeColumns } from '#/modules/inventory/availability.ts';
import { nightsOfProperty } from '#/modules/inventory/queries/availability.ts';
import {
  type RatePlanRow,
  type RateRow,
  nightPrice,
  pricedBy,
  rateFor,
  ratePlanColumns,
  rateRuleColumns,
} from '#/modules/rates/services/quote.ts';
import {
  type RestrictionRow,
  loadRestrictions,
  ruleOf,
} from '#/modules/rates/services/restrictions.ts';
import {
  type RoomPricing,
  loadRoomPricing,
  roomPriceFor,
} from '#/modules/rates/services/roomPricing.ts';
import { HORIZON_DAYS, type RateNight } from '../adapter.ts';

type Kind = (typeof ARI_KINDS)[number];

type Priced = RateNight;

export interface Cell<Value extends AriValue> {
  externalId: string;
  night: string;
  value: Value;
  /** The fields that differ from what the channel manager has; all of them when it has none. */
  changes?: Partial<Value>;
}

/** What PMS wants each OTA room and rate to show, night by night. */
export interface Ari {
  availability: Cell<{ available: number }>[];
  rates: Cell<Priced>[];
}

export interface Selling {
  id: string;
  propertyId: string;
  status: (typeof CONNECTION_STATUSES)[number];
}

interface Span {
  from: string;
  /** The night after the last one. */
  to: string;
  nights: string[];
}

const spanFrom = (from: string): Span => {
  const to = addDays(from, HORIZON_DAYS);

  return { from, to, nights: nightsOf(from, to) };
};

/** A failing connection still sells: its pushes fail, the rooms are still for sale. */
const sells = (connection: Selling) =>
  connection.status === 'active' || connection.status === 'failing';

const availabilityOf = async (
  tx: Tx,
  connection: Selling,
  span: Span,
  types: Map<string, RoomTypeRow>,
) => {
  const maps = await tx
    .select({
      roomTypeId: channelRoomMaps.roomTypeId,
      externalId: channelRoomMaps.externalId,
      holdBack: channelRoomMaps.holdBack,
    })
    .from(channelRoomMaps)
    .where(eq(channelRoomMaps.connectionId, connection.id))
    .orderBy(channelRoomMaps.externalId);

  if (maps.length === 0) return [];

  const left = await nightsOfProperty(tx, {
    propertyId: connection.propertyId,
    from: span.from,
    to: span.to,
    roomTypeIds: maps.map((map) => map.roomTypeId),
  });

  const available = new Map(
    left.map((night) => [`${night.roomTypeId}:${night.night}`, night.available]),
  );

  return maps.flatMap((map) => {
    const onSale = sells(connection) && types.get(map.roomTypeId)?.status === 'active';

    return span.nights.map((night) => ({
      externalId: map.externalId,
      night,
      value: {
        available: onSale
          ? Math.max((available.get(`${map.roomTypeId}:${night}`) ?? 0) - map.holdBack, 0)
          : 0,
      },
    }));
  });
};

const shortest = (...limits: (number | null)[]) => {
  const set = limits.filter((limit) => limit !== null);

  return set.length ? Math.min(...set) : null;
};

interface Prices {
  rules: RateRow[];
  restrictions: RestrictionRow[];
  pricing: RoomPricing;
}

/**
 * The desk's price for the room type's base occupancy, after pricing rules and the map's
 * markup. A night without a price, or an inactive plan or room type, stops selling.
 */
const pricedOf = (plan: RatePlanRow, type: RoomTypeRow, prices: Prices, markupPercent: number) => {
  const { ratePlanId, adjustPercent } = pricedBy(plan);

  const rules = prices.rules.filter(
    (rule) => rule.ratePlanId === ratePlanId && rule.roomTypeId === type.id,
  );

  const onSale = plan.status === 'active' && type.status === 'active';
  const party = { adults: type.baseOccupancy, children: 0 };

  return (night: string): Priced => {
    const rule = ruleOf(prices.restrictions, {
      ratePlanId: plan.id,
      parentId: plan.parentId,
      roomTypeId: type.id,
      night,
    });

    const rate = onSale ? rateFor(rules, night) : undefined;
    const base = rate ? nightPrice(rate, type, party, adjustPercent) : 0;
    // OTAs keep a pushed price until the next push, so book-ahead rules never reach them.
    const price = roomPriceFor(prices.pricing, type.productId, base, 1, base, null);

    return {
      rate: rate ? Math.round(price * (1 + markupPercent / 100)) : null,
      stopSell: rate === undefined || rule.stopSell,
      closedToArrival: rule.closedToArrival,
      closedToDeparture: rule.closedToDeparture,
      minStay: Math.max(plan.minStay, rule.minStay ?? 1),
      maxStay: shortest(plan.maxStay, rule.maxStay),
    };
  };
};

const ratesOf = async (
  tx: Tx,
  connection: Selling,
  span: Span,
  types: Map<string, RoomTypeRow>,
) => {
  const maps = await tx
    .select({
      roomTypeId: channelRateMaps.roomTypeId,
      ratePlanId: channelRateMaps.ratePlanId,
      externalId: channelRateMaps.externalId,
      markupPercent: channelRateMaps.markupPercent,
    })
    .from(channelRateMaps)
    .where(eq(channelRateMaps.connectionId, connection.id))
    .orderBy(channelRateMaps.externalId);

  if (maps.length === 0) return [];

  const plans = await tx
    .select(ratePlanColumns)
    .from(ratePlans)
    .where(inArray(ratePlans.id, [...new Set(maps.map((map) => map.ratePlanId))]));

  const prices: Prices = {
    rules: await tx
      .select(rateRuleColumns)
      .from(rates)
      .where(
        inArray(rates.ratePlanId, [...new Set(plans.map((plan) => pricedBy(plan).ratePlanId))]),
      ),
    restrictions: await loadRestrictions(tx, {
      propertyId: connection.propertyId,
      from: span.from,
      to: addDays(span.to, -1),
      channels: true,
    }),
    pricing: await loadRoomPricing(tx, connection.propertyId),
  };

  const byId = new Map(plans.map((plan) => [plan.id, plan]));

  return maps.flatMap((map) => {
    const plan = byId.get(map.ratePlanId);
    const type = types.get(map.roomTypeId);

    if (!plan || !type) return [];

    const on = pricedOf(plan, type, prices, map.markupPercent);

    return span.nights.map((night) => ({ externalId: map.externalId, night, value: on(night) }));
  });
};

/** Every mapped room and rate from `from` to the end of the horizon. */
export const desiredAri = async (tx: Tx, connection: Selling, from: string): Promise<Ari> => {
  const span = spanFrom(from);

  const types = new Map(
    (
      await tx
        .select(roomTypeColumns)
        .from(roomTypes)
        .where(eq(roomTypes.propertyId, connection.propertyId))
    ).map((type) => [type.id, type]),
  );

  return {
    availability: await availabilityOf(tx, connection, span, types),
    rates: await ratesOf(tx, connection, span, types),
  };
};

/** jsonb keeps its own key order, so values compare by their fields. */
const keyOf = (value: AriValue) =>
  'available' in value
    ? String(value.available)
    : [
        value.rate,
        value.stopSell,
        value.closedToArrival,
        value.closedToDeparture,
        value.minStay,
        value.maxStay,
      ].join('|');

/** The cells that differ from what the channel manager last accepted. */
export const changedAri = async (
  tx: Tx,
  connectionId: string,
  from: string,
  desired: Ari,
): Promise<Ari> => {
  const stored = await tx
    .select({
      kind: channelAri.kind,
      externalId: channelAri.externalId,
      night: channelAri.night,
      value: channelAri.value,
    })
    .from(channelAri)
    .where(and(eq(channelAri.connectionId, connectionId), gte(channelAri.night, from)));

  const sent = new Map(
    stored.map((cell) => [`${cell.kind}:${cell.externalId}:${cell.night}`, cell.value]),
  );

  const changed = <Value extends AriValue>(kind: Kind, cells: Cell<Value>[]) =>
    cells.flatMap((cell) => {
      const before = sent.get(`${kind}:${cell.externalId}:${cell.night}`) as Value | undefined;

      if (before === undefined) return [{ ...cell, changes: cell.value }];
      if (keyOf(before) === keyOf(cell.value)) return [];

      const fields = Object.keys(cell.value) as (keyof Value)[];
      const changes = Object.fromEntries(
        fields
          .filter((field) => before[field] !== cell.value[field])
          .map((field) => [field, cell.value[field]]),
      ) as Partial<Value>;

      return [{ ...cell, changes }];
    });

  return {
    availability: changed('availability', desired.availability),
    rates: changed('rate', desired.rates),
  };
};

/** Field names count: a run of min stays never merges with a run of prices. */
const fieldsKey = (fields: object) =>
  JSON.stringify(Object.entries(fields).sort(([a], [b]) => a.localeCompare(b)));

type Run<Fields> = Fields & { externalId: string; from: string; to: string };

/** Neighbouring nights of one room or rate whose `fieldsOf` match go as one run. */
export const runsOf = <Value extends AriValue, Fields extends object>(
  cells: Cell<Value>[],
  fieldsOf: (cell: Cell<Value>) => Fields,
): Run<Fields>[] =>
  cells
    .reduce<{ run: Run<Fields>; key: string }[]>((runs, cell) => {
      const fields = fieldsOf(cell);
      const key = fieldsKey(fields);
      const last = runs.at(-1);

      if (
        last &&
        last.run.externalId === cell.externalId &&
        addDays(last.run.to, 1) === cell.night &&
        last.key === key
      ) {
        last.run.to = cell.night;

        return runs;
      }

      runs.push({
        run: { ...fields, externalId: cell.externalId, from: cell.night, to: cell.night },
        key,
      });

      return runs;
    }, [])
    .map(({ run }) => run);

const CHUNK = 1000;

/** Records what the channel manager accepted, so the next push sends only the difference. */
export const saveAri = async (
  tx: Tx,
  owner: { orgId: string; connectionId: string },
  kind: Kind,
  cells: Cell<AriValue>[],
) => {
  const chunks = Array.from({ length: Math.ceil(cells.length / CHUNK) }, (_, index) =>
    cells.slice(index * CHUNK, (index + 1) * CHUNK),
  );

  await inOrder(chunks, (chunk) =>
    tx
      .insert(channelAri)
      .values(chunk.map((cell) => ({ ...owner, kind, ...cell })))
      .onConflictDoUpdate({
        target: [
          channelAri.orgId,
          channelAri.connectionId,
          channelAri.kind,
          channelAri.externalId,
          channelAri.night,
        ],
        set: { value: sql`excluded.value` },
      }),
  );
};

/** Forgets the nights before `before`, or every night: the next push then sends them all. */
export const forgetAri = (tx: Tx, connectionId: string, before?: string) =>
  tx
    .delete(channelAri)
    .where(
      and(
        eq(channelAri.connectionId, connectionId),
        before === undefined ? undefined : lt(channelAri.night, before),
      ),
    );
