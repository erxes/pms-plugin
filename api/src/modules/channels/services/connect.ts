import { randomBytes, randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { sha256 } from '@erxes/plugin-sdk/integrations';
import { and, asc, count, eq, inArray, or } from 'drizzle-orm';
import { config } from '#/config.ts';
import { type Tx, uniqueViolation, withOrg } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { channelConnections, channelRateMaps, channelRoomMaps } from '#/db/schema/channels.ts';
import { roomTypes, rooms } from '#/db/schema/property.ts';
import { ratePlans, rates } from '#/db/schema/rates.ts';
import { fail } from '#/lib/errors.ts';
import { inOrder } from '#/lib/sequence.ts';
import { logger } from '#/runtime/logger.ts';
import { openProperty, type PropertyRow } from '#/modules/properties/procedures/properties.ts';
import { pricedBy, ratePlanColumns } from '#/modules/rates/services/quote.ts';
import type { Account, ChannelAdapter, PropertyFacts } from '../adapter.ts';
import { ADAPTERS } from '../adapters.ts';
import { type AccountRow, accountOf, asked, loadAccount } from './accounts.ts';
import { loadConnection } from './connections.ts';
import { logMessage } from './messages.ts';
import { activeChannelCodes } from './otas.ts';
import { summary } from '#/manifest/summaries.ts';

export interface Connecting {
  propertyId: string;
  /** `create` makes the property, its room types and rate plans on the channel manager; `link` uses one already there. */
  mode: 'create' | 'link';
  externalId?: string | undefined;
}

type Made = typeof channelRoomMaps.$inferInsert;

type MadeRate = typeof channelRateMaps.$inferInsert;

interface Products {
  roomMaps: Omit<Made, 'orgId' | 'connectionId'>[];
  rateMaps: Omit<MadeRate, 'orgId' | 'connectionId'>[];
}

/** Where the channel manager posts this connection's bookings. */
const hookUrl = (adapter: string, orgId: string, connectionId: string) =>
  `${config.publicUrl}/channels/v1/${adapter}/${orgId}/${connectionId}`;

const factsOf = (property: PropertyRow): PropertyFacts => ({
  name: property.name,
  type: property.type,
  currency: property.currency,
  timezone: property.timezone,
  email: property.email,
  phone: property.phone,
  address: property.address,
  city: property.city,
  region: property.region,
  postalCode: property.postalCode,
  country: property.country,
  latitude: property.latitude,
  longitude: property.longitude,
});

/** One connection per property and account, and one per property on the channel manager. */
const assertFree = async (tx: Tx, accountId: string, property: PropertyRow, input: Connecting) => {
  const [taken] = await tx
    .select({ propertyId: channelConnections.propertyId })
    .from(channelConnections)
    .where(
      and(
        eq(channelConnections.accountId, accountId),
        input.externalId
          ? or(
              eq(channelConnections.propertyId, property.id),
              eq(channelConnections.externalId, input.externalId),
            )
          : eq(channelConnections.propertyId, property.id),
      ),
    );

  if (!taken) return;

  if (taken.propertyId === property.id) {
    throw fail('TAKEN', `${property.name} is already connected`, { field: 'propertyId' });
  }

  throw fail('TAKEN', 'Another property is connected to that one', { field: 'externalId' });
};

/** The active room types with their sellable rooms, and each active plan's priced room types. */
const sellingOf = async (tx: Tx, propertyId: string) => {
  const types = await tx
    .select({
      id: roomTypes.id,
      name: roomTypes.name,
      maxAdults: roomTypes.maxAdults,
      maxChildren: roomTypes.maxChildren,
      baseOccupancy: roomTypes.baseOccupancy,
      rooms: count(rooms.id),
    })
    .from(roomTypes)
    .innerJoin(rooms, and(eq(rooms.roomTypeId, roomTypes.id), eq(rooms.sellable, true)))
    .where(and(eq(roomTypes.propertyId, propertyId), eq(roomTypes.status, 'active')))
    .groupBy(roomTypes.id)
    .orderBy(asc(roomTypes.name));

  const plans = await tx
    .select(ratePlanColumns)
    .from(ratePlans)
    .where(and(eq(ratePlans.propertyId, propertyId), eq(ratePlans.status, 'active')))
    .orderBy(asc(ratePlans.name));

  const priced = plans.length
    ? await tx
        .selectDistinct({ ratePlanId: rates.ratePlanId, roomTypeId: rates.roomTypeId })
        .from(rates)
        .where(
          inArray(rates.ratePlanId, [...new Set(plans.map((plan) => pricedBy(plan).ratePlanId))]),
        )
    : [];

  const pairs = plans.flatMap((plan) =>
    types
      .filter((type) =>
        priced.some(
          (rate) => rate.ratePlanId === pricedBy(plan).ratePlanId && rate.roomTypeId === type.id,
        ),
      )
      .map((type) => ({ plan, type })),
  );

  return { types, pairs };
};

type Selling = Awaited<ReturnType<typeof sellingOf>>;

/** Makes the room types, then each plan for each room type it prices, one call at a time. */
const createProducts = async (
  adapter: ChannelAdapter,
  account: Account,
  property: PropertyRow,
  externalPropertyId: string,
  { types, pairs }: Selling,
): Promise<Products> => {
  const roomMaps: Products['roomMaps'] = [];
  const rateMaps: Products['rateMaps'] = [];

  await inOrder(types, async (type) => {
    const externalId = await asked(
      adapter.createRoomType(account, {
        externalPropertyId,
        name: type.name,
        rooms: type.rooms,
        maxAdults: type.maxAdults,
        maxChildren: type.maxChildren,
        baseOccupancy: type.baseOccupancy,
      }),
    );

    roomMaps.push({ roomTypeId: type.id, externalId, externalName: type.name });
  });

  await inOrder(pairs, async ({ plan, type }) => {
    const room = roomMaps.find((map) => map.roomTypeId === type.id);

    if (!room) return;

    const externalId = await asked(
      adapter.createRatePlan(account, {
        externalPropertyId,
        externalRoomTypeId: room.externalId,
        name: plan.name,
        currency: property.currency,
        occupancy: type.baseOccupancy,
      }),
    );

    rateMaps.push({
      roomTypeId: type.id,
      ratePlanId: plan.id,
      externalId,
      externalName: plan.name,
    });
  });

  return { roomMaps, rateMaps };
};

const linked = async (adapter: ChannelAdapter, account: Account, externalId?: string) => {
  const listed = await asked(adapter.properties(account));

  const property = listed.find((one) => one.externalId === externalId);

  if (!property) {
    throw fail('CHANNEL_REFUSED', 'The channel manager has no such property', {
      reason: 'No such property in this account',
    });
  }

  return property.externalId;
};

const prepare = (orgId: string, input: Connecting) =>
  withOrg(orgId, async (tx) => {
    const account = await loadAccount(tx, 'channex');
    const property = await openProperty(tx, input.propertyId);

    await assertFree(tx, account.id, property, input);

    const selling =
      input.mode === 'create' ? await sellingOf(tx, property.id) : { types: [], pairs: [] };

    return { account, property, selling };
  });

const taken = (error: unknown): never => {
  const constraint = uniqueViolation(error);

  if (constraint?.includes('external')) {
    throw fail('TAKEN', 'Another property is connected to that one', { field: 'externalId' });
  }

  if (constraint)
    throw fail('TAKEN', 'This property is already connected', { field: 'propertyId' });

  throw error;
};

interface Saved {
  account: AccountRow;
  property: PropertyRow;
  id: string;
  externalId: string;
  secret: string;
  webhookId: string;
  channels: string[];
  products: Products;
}

const save = (member: PluginMember, saved: Saved) =>
  withOrg(member.orgId, async (tx) => {
    const { orgId, userId } = member;
    const { account, property, id, products } = saved;

    await tx
      .insert(channelConnections)
      .values({
        id,
        orgId,
        propertyId: property.id,
        accountId: account.id,
        externalId: saved.externalId,
        inboundTokenHash: sha256(saved.secret),
        webhookId: saved.webhookId,
        channels: saved.channels,
        createdBy: userId,
      })
      .catch(taken);

    if (products.roomMaps.length) {
      await tx
        .insert(channelRoomMaps)
        .values(products.roomMaps.map((map) => ({ ...map, orgId, connectionId: id })));
    }

    if (products.rateMaps.length) {
      await tx
        .insert(channelRateMaps)
        .values(products.rateMaps.map((map) => ({ ...map, orgId, connectionId: id })));
    }

    await logMessage(tx, orgId, id, {
      kind: 'setup',
      result: 'ok',
      summary: `Connected to ${saved.externalId}: ${products.roomMaps.length} room types and ${products.rateMaps.length} rate plans made`,
    });

    await publishEvent(tx, {
      orgId,
      propertyId: property.id,
      type: 'pms.channel.connected',
      entityType: 'channel',
      entityId: id,
      payload: { connectionId: id, propertyId: property.id, adapter: account.adapter },
      summary: summary('{{property}} connected to the channel manager', {
        property: property.name,
      }),
      actorUserId: userId,
    });

    await recordAudit(tx, {
      orgId,
      userId,
      action: 'pms.channel.connected',
      targetType: 'channel',
      targetId: id,
      targetLabel: property.name,
      changes: { externalId: saved.externalId, adapter: account.adapter },
    });

    return loadConnection(tx, id);
  });

/**
 * Connects a property to the organisation's channel manager. The calls to it run outside a
 * transaction, then the connection is saved in one. It starts in `mapping`: nothing is sold
 * until a member checks the room and rate maps and activates it.
 */
export const connectChannel = async (member: PluginMember, input: Connecting) => {
  const { account, property, selling } = await prepare(member.orgId, input);
  const adapter = ADAPTERS[account.adapter];
  const key = await accountOf(member.orgId, account);

  const externalId =
    input.mode === 'link'
      ? await linked(adapter, key, input.externalId)
      : await asked(adapter.createProperty(key, factsOf(property)));

  const products =
    input.mode === 'create'
      ? await createProducts(adapter, key, property, externalId, selling)
      : { roomMaps: [], rateMaps: [] };

  const id = randomUUID();
  const secret = randomBytes(32).toString('base64url');

  const webhookId = await asked(
    adapter.subscribe(key, {
      externalPropertyId: externalId,
      url: hookUrl(account.adapter, member.orgId, id),
      secret,
    }),
  );

  const channels = await activeChannelCodes(adapter, key, externalId).catch((error: unknown) => {
    logger.warn(
      { err: error, orgId: member.orgId, connectionId: id },
      'Initial channel list unavailable',
    );

    return [];
  });

  return save(member, { account, property, id, externalId, secret, webhookId, channels, products });
};
