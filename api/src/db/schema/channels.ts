import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { base, percent, table } from '../table.ts';
import { properties, roomTypes } from './property.ts';
import { ratePlans } from './rates.ts';

/** The channel managers PMS speaks to; each has an adapter in `modules/channels/adapters.ts`. */
export const CHANNEL_ADAPTERS = ['channex'] as const;

/** A channel manager's test server or its real one; each has its own keys. */
export const CHANNEL_ENVIRONMENTS = ['sandbox', 'live'] as const;

/** An organisation's key to one channel manager, entered once on Settings › Integrations. */
export const channelAccounts = table(
  'channel_accounts',
  {
    ...base(),
    adapter: text({ enum: CHANNEL_ADAPTERS }).notNull(),
    environment: text({ enum: CHANNEL_ENVIRONMENTS }).notNull(),
    /** The API key, sealed in core's vault: this table never holds it. */
    secretId: text().notNull(),
    /** The key's last four characters, so a person can tell keys apart. */
    hint: text().notNull(),
    verifiedAt: timestamp({ withTimezone: true }).notNull(),
    createdBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('pms_channel_accounts_org_adapter_key').on(t.orgId, t.adapter),
    unique('pms_channel_accounts_org_id_key').on(t.orgId, t.id),
  ],
);

/**
 * mapping: linked, not selling yet. active: sends rooms and prices, takes bookings. paused: a
 * person stopped it. failing: the channel manager refused the key, or nothing got through for
 * 30 minutes; reconcile keeps trying and a success makes it active again.
 */
export const CONNECTION_STATUSES = ['mapping', 'active', 'paused', 'failing'] as const;

/** One property sold through one channel manager account. */
export const channelConnections = table(
  'channel_connections',
  {
    ...base(),
    propertyId: text().notNull(),
    accountId: text().notNull(),
    /** The property's id in the channel manager. */
    externalId: text().notNull(),
    status: text({ enum: CONNECTION_STATUSES }).notNull().default('mapping'),
    /** The OTAs the channel manager sells the property on, by its channel names (CTrip, BookingCom). */
    channels: text().array().notNull().default([]),
    /** sha256 of the secret the channel manager sends with each webhook. */
    inboundTokenHash: text().notNull(),
    webhookId: text(),
    /** When the last push that got through started: every change before it was sent. */
    syncedAt: timestamp({ withTimezone: true }),
    /** The last push of every night, sent at most once a day. */
    fullSyncAt: timestamp({ withTimezone: true }),
    /** The last booking pull that got through. */
    pulledAt: timestamp({ withTimezone: true }),
    /** The first failure since the last success; 30 minutes of failures make it failing. */
    errorSince: timestamp({ withTimezone: true }),
    lastError: text(),
    closeoutAlerted: boolean().notNull().default(false),
    /** Pushes that failed in a row; at the limit PMS stops retrying until a member asks again. */
    pushFailures: integer().notNull().default(0),
    pushRetryAt: timestamp({ withTimezone: true }),
    activatedAt: timestamp({ withTimezone: true }),
    activatedBy: text(),
    createdBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('pms_channel_connections_org_property_account_key').on(
      t.orgId,
      t.propertyId,
      t.accountId,
    ),
    uniqueIndex('pms_channel_connections_org_account_external_key').on(
      t.orgId,
      t.accountId,
      t.externalId,
    ),
    unique('pms_channel_connections_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_channel_connections_property_fk',
      columns: [t.orgId, t.propertyId],
      foreignColumns: [properties.orgId, properties.id],
    }),
    foreignKey({
      name: 'pms_channel_connections_account_fk',
      columns: [t.orgId, t.accountId],
      foreignColumns: [channelAccounts.orgId, channelAccounts.id],
    }),
  ],
);

/** A PMS room type and the channel manager's room type it sells as. */
export const channelRoomMaps = table(
  'channel_room_maps',
  {
    ...base(),
    connectionId: text().notNull(),
    roomTypeId: text().notNull(),
    externalId: text().notNull(),
    externalName: text().notNull().default(''),
    /** Rooms kept off the channels: they get the free count less this, never below none. */
    holdBack: integer().notNull().default(0),
  },
  (t) => [
    uniqueIndex('pms_channel_room_maps_org_connection_room_type_key').on(
      t.orgId,
      t.connectionId,
      t.roomTypeId,
    ),
    uniqueIndex('pms_channel_room_maps_org_connection_external_key').on(
      t.orgId,
      t.connectionId,
      t.externalId,
    ),
    check('pms_channel_room_maps_hold_back_check', sql`${t.holdBack} >= 0`),
    foreignKey({
      name: 'pms_channel_room_maps_connection_fk',
      columns: [t.orgId, t.connectionId],
      foreignColumns: [channelConnections.orgId, channelConnections.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'pms_channel_room_maps_room_type_fk',
      columns: [t.orgId, t.roomTypeId],
      foreignColumns: [roomTypes.orgId, roomTypes.id],
    }).onDelete('cascade'),
  ],
);

/** A PMS rate plan on one room type, and the channel manager's rate plan it sells as. */
export const channelRateMaps = table(
  'channel_rate_maps',
  {
    ...base(),
    connectionId: text().notNull(),
    roomTypeId: text().notNull(),
    ratePlanId: text().notNull(),
    externalId: text().notNull(),
    externalName: text().notNull().default(''),
    /** Added to the PMS price on the channels, to cover their commission. */
    markupPercent: percent().notNull().default(0),
  },
  (t) => [
    uniqueIndex('pms_channel_rate_maps_org_connection_plan_key').on(
      t.orgId,
      t.connectionId,
      t.roomTypeId,
      t.ratePlanId,
    ),
    uniqueIndex('pms_channel_rate_maps_org_connection_external_key').on(
      t.orgId,
      t.connectionId,
      t.externalId,
    ),
    check(
      'pms_channel_rate_maps_markup_check',
      sql`${t.markupPercent} > -100 and ${t.markupPercent} <= 300`,
    ),
    foreignKey({
      name: 'pms_channel_rate_maps_connection_fk',
      columns: [t.orgId, t.connectionId],
      foreignColumns: [channelConnections.orgId, channelConnections.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'pms_channel_rate_maps_room_type_fk',
      columns: [t.orgId, t.roomTypeId],
      foreignColumns: [roomTypes.orgId, roomTypes.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'pms_channel_rate_maps_rate_plan_fk',
      columns: [t.orgId, t.ratePlanId],
      foreignColumns: [ratePlans.orgId, ratePlans.id],
    }).onDelete('cascade'),
  ],
);

/** Free rooms of a room type, or a rate plan's price and restrictions, on one night. */
export const AriValue = z.union([
  z.object({ available: z.number().int().min(0) }),
  z.object({
    rate: z.number().int().nullable(),
    stopSell: z.boolean(),
    closedToArrival: z.boolean(),
    closedToDeparture: z.boolean(),
    minStay: z.number().int(),
    maxStay: z.number().int().nullable(),
  }),
]);

export type AriValue = z.infer<typeof AriValue>;

export const ARI_KINDS = ['availability', 'rate'] as const;

/** What the channel manager was last told, per room type or rate plan and night. */
export const channelAri = table(
  'channel_ari',
  {
    ...base(),
    connectionId: text().notNull(),
    kind: text({ enum: ARI_KINDS }).notNull(),
    /** The channel manager's room type (availability) or rate plan (rate). */
    externalId: text().notNull(),
    night: date({ mode: 'string' }).notNull(),
    value: jsonb().$type<AriValue>().notNull(),
  },
  (t) => [
    uniqueIndex('pms_channel_ari_org_connection_cell_key').on(
      t.orgId,
      t.connectionId,
      t.kind,
      t.externalId,
      t.night,
    ),
    foreignKey({
      name: 'pms_channel_ari_connection_fk',
      columns: [t.orgId, t.connectionId],
      foreignColumns: [channelConnections.orgId, channelConnections.id],
    }).onDelete('cascade'),
  ],
);

export const MESSAGE_DIRECTIONS = ['out', 'in'] as const;

export const MESSAGE_KINDS = [
  'setup',
  'products',
  'availability',
  'restrictions',
  'bookings',
  'ack',
  'webhook',
  'channels',
] as const;

/**
 * ok; warning: some values were dropped; retry: tried again later; refused; unauthorized;
 * dead: retried up to the limit, so PMS stopped until a member retries it.
 */
export const MESSAGE_RESULTS = [
  'ok',
  'warning',
  'retry',
  'refused',
  'unauthorized',
  'dead',
] as const;

/** Each call to or from a channel manager; payloads emptied after 30 days, rows after 90. */
export const channelMessages = table(
  'channel_messages',
  {
    ...base(),
    connectionId: text().notNull(),
    direction: text({ enum: MESSAGE_DIRECTIONS }).notNull(),
    kind: text({ enum: MESSAGE_KINDS }).notNull(),
    exhausted: boolean().notNull().default(false),
    result: text({ enum: MESSAGE_RESULTS }).notNull(),
    httpStatus: integer(),
    summary: text().notNull().default(''),
    error: text(),
    /** How many nights of rooms or rates it carried. */
    cells: integer().notNull().default(0),
    durationMs: integer().notNull().default(0),
    /** The channel manager's id for the call, such as a Channex task id. */
    externalId: text(),
    /** The request or answer without keys or guest contact. */
    payload: jsonb(),
  },
  (t) => [
    index('pms_channel_messages_org_connection_created_idx').on(
      t.orgId,
      t.connectionId,
      t.createdAt.desc(),
      t.id.desc(),
    ),
    index('pms_channel_messages_org_created_idx').on(t.orgId, t.createdAt),
    foreignKey({
      name: 'pms_channel_messages_connection_fk',
      columns: [t.orgId, t.connectionId],
      foreignColumns: [channelConnections.orgId, channelConnections.id],
    }).onDelete('cascade'),
  ],
);
