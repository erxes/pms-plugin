import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  channelConnections,
  channelMessages,
  channelRateMaps,
  channelRoomMaps,
} from '#/db/schema/channels.ts';

const Connection = createSelectSchema(channelConnections).pick({
  id: true,
  propertyId: true,
  accountId: true,
  externalId: true,
  status: true,
  channels: true,
  webhookId: true,
  syncedAt: true,
  fullSyncAt: true,
  pulledAt: true,
  errorSince: true,
  lastError: true,
  activatedAt: true,
  activatedBy: true,
  createdAt: true,
  updatedAt: true,
});

export const ListedConnection = Connection.extend({
  propertyName: z.string(),
  /** OTA bookings that could not be applied and wait for staff. */
  attention: z.number().int().nonnegative(),
});

const RoomMap = createSelectSchema(channelRoomMaps)
  .pick({ id: true, roomTypeId: true, externalId: true, externalName: true, holdBack: true })
  .extend({ roomTypeName: z.string() });

const RateMap = createSelectSchema(channelRateMaps)
  .pick({
    id: true,
    roomTypeId: true,
    ratePlanId: true,
    externalId: true,
    externalName: true,
    markupPercent: true,
  })
  .extend({ ratePlanName: z.string() });

export const ConnectionDetail = ListedConnection.extend({
  roomMaps: z.array(RoomMap),
  rateMaps: z.array(RateMap),
});

export const Message = createSelectSchema(channelMessages).pick({
  id: true,
  direction: true,
  kind: true,
  result: true,
  httpStatus: true,
  summary: true,
  error: true,
  externalId: true,
  cells: true,
  durationMs: true,
  payload: true,
  createdAt: true,
});

const Listed = z.object({ externalId: z.string(), name: z.string() });

export const RemoteProducts = z.object({
  roomTypes: z.array(Listed),
  ratePlans: z.array(Listed.extend({ roomTypeExternalId: z.string().nullable() })),
});

export const RemoteProperty = Listed;
