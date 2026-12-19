import { and, asc, eq, not } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { channelBookings } from '#/db/schema/channelBookings.ts';
import {
  channelAccounts,
  channelConnections,
  channelRateMaps,
  channelRoomMaps,
} from '#/db/schema/channels.ts';
import { properties, roomTypes } from '#/db/schema/property.ts';
import { ratePlans } from '#/db/schema/rates.ts';
import { found } from '#/lib/errors.ts';
import { accessibleProperties, type PropertyAccess } from '#/modules/access/services/access.ts';
import { accountColumns } from './accounts.ts';

const connectionColumns = {
  id: channelConnections.id,
  propertyId: channelConnections.propertyId,
  accountId: channelConnections.accountId,
  externalId: channelConnections.externalId,
  status: channelConnections.status,
  closeoutAlerted: channelConnections.closeoutAlerted,
  pushFailures: channelConnections.pushFailures,
  pushRetryAt: channelConnections.pushRetryAt,
  channels: channelConnections.channels,
  webhookId: channelConnections.webhookId,
  syncedAt: channelConnections.syncedAt,
  fullSyncAt: channelConnections.fullSyncAt,
  pulledAt: channelConnections.pulledAt,
  errorSince: channelConnections.errorSince,
  lastError: channelConnections.lastError,
  activatedAt: channelConnections.activatedAt,
  activatedBy: channelConnections.activatedBy,
  createdAt: channelConnections.createdAt,
  updatedAt: channelConnections.updatedAt,
};

export const loadConnection = async (tx: Tx, id: string, lock?: 'update') => {
  const query = tx
    .select(connectionColumns)
    .from(channelConnections)
    .where(eq(channelConnections.id, id));

  return found((await (lock ? query.for(lock) : query))[0], 'channel_connection');
};

export type ConnectionRow = Awaited<ReturnType<typeof loadConnection>>;

/** The connection and the account it sells through, or null when it was removed. */
export const connectionAt = async (tx: Tx, id: string) => {
  const [row] = await tx
    .select({ connection: connectionColumns, account: accountColumns })
    .from(channelConnections)
    .innerJoin(channelAccounts, eq(channelAccounts.id, channelConnections.accountId))
    .where(eq(channelConnections.id, id));

  return row ?? null;
};

/** A connection's row with its property's name and the OTA bookings waiting for staff. */
const listedColumns = (tx: Tx) => ({
  ...connectionColumns,
  propertyName: properties.name,
  attention: tx.$count(
    channelBookings,
    and(
      eq(channelBookings.connectionId, channelConnections.id),
      eq(channelBookings.state, 'needs_attention'),
    ),
  ),
});

/** A property's connections, with its name. */
export const listConnections = (tx: Tx, propertyId: string) =>
  tx
    .select(listedColumns(tx))
    .from(channelConnections)
    .innerJoin(properties, eq(properties.id, channelConnections.propertyId))
    .where(eq(channelConnections.propertyId, propertyId))
    .orderBy(asc(properties.name), asc(channelConnections.createdAt));

/** A connection with its room type and rate plan maps. */
export const detailOf = async (tx: Tx, id: string) => {
  const [connection] = await tx
    .select(listedColumns(tx))
    .from(channelConnections)
    .innerJoin(properties, eq(properties.id, channelConnections.propertyId))
    .where(eq(channelConnections.id, id));

  const roomMaps = await tx
    .select({
      id: channelRoomMaps.id,
      roomTypeId: channelRoomMaps.roomTypeId,
      externalId: channelRoomMaps.externalId,
      externalName: channelRoomMaps.externalName,
      holdBack: channelRoomMaps.holdBack,
      roomTypeName: roomTypes.name,
    })
    .from(channelRoomMaps)
    .innerJoin(roomTypes, eq(roomTypes.id, channelRoomMaps.roomTypeId))
    .where(eq(channelRoomMaps.connectionId, id))
    .orderBy(asc(roomTypes.name));

  const rateMaps = await tx
    .select({
      id: channelRateMaps.id,
      roomTypeId: channelRateMaps.roomTypeId,
      ratePlanId: channelRateMaps.ratePlanId,
      externalId: channelRateMaps.externalId,
      externalName: channelRateMaps.externalName,
      markupPercent: channelRateMaps.markupPercent,
      ratePlanName: ratePlans.name,
    })
    .from(channelRateMaps)
    .innerJoin(ratePlans, eq(ratePlans.id, channelRateMaps.ratePlanId))
    .where(eq(channelRateMaps.connectionId, id))
    .orderBy(asc(ratePlans.name));

  return { ...found(connection, 'channel_connection'), roomMaps, rateMaps };
};

/** The channel manager's properties connected to a property the member may not work in. */
export const connectedElsewhere = async (tx: Tx, access: PropertyAccess) => {
  const theirs = accessibleProperties(access, channelConnections.propertyId);

  if (!theirs) return new Set<string>();

  const rows = await tx
    .select({ externalId: channelConnections.externalId })
    .from(channelConnections)
    .where(not(theirs));

  return new Set(rows.map((row) => row.externalId));
};
