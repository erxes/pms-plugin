import {
  foreignKey,
  index,
  jsonb,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { base, table } from '../table.ts';
import { channelConnections } from './channels.ts';

export const BOOKING_STATUSES = ['new', 'modified', 'cancelled'] as const;

/**
 * received: stored, not applied yet; the next pull or reconcile applies it. applied: the
 * reservations match it. needs_attention: it can't apply until a person fixes the cause.
 */
export const BOOKING_STATES = ['received', 'applied', 'needs_attention'] as const;

const Night = z.object({ date: z.string(), amount: z.number().int() });

/** A booked room as every adapter reports it; amounts are in the currency's minor units. */
export const ChannelRoom = z.object({
  externalId: z.string(),
  roomTypeExternalId: z.string().nullable(),
  ratePlanExternalId: z.string().nullable(),
  checkIn: z.string(),
  checkOut: z.string(),
  adults: z.number().int().min(0),
  children: z.number().int().min(0),
  nights: z.array(Night),
  amount: z.number().int(),
  guestName: z.string(),
  cancelled: z.boolean(),
});

export const ChannelGuest = z.object({
  firstName: z.string(),
  lastName: z.string(),
  email: z.string(),
  phone: z.string(),
  country: z.string(),
  language: z.string(),
});

/** One revision of an OTA booking, as every adapter reports it: the whole booking each time. */
export const ChannelBooking = z.object({
  revisionId: z.string(),
  externalId: z.string(),
  externalPropertyId: z.string().nullable(),
  /** The OTA's code (CTP, BDC), its name, and the reservation number the guest knows. */
  ota: z.string(),
  otaName: z.string(),
  otaReference: z.string(),
  status: z.enum(BOOKING_STATUSES),
  /** When the channel manager took this revision, in UTC. */
  revisedAt: z.iso.datetime(),
  currency: z.string(),
  amount: z.number().int(),
  /** What the OTA says the guest owes for cancelling; 0 when it says nothing. */
  cancellationFee: z.number().int().min(0),
  commission: z.number().int().nullable(),
  /** The OTA took the guest's money and pays the hotel. */
  prepaid: z.boolean(),
  guest: ChannelGuest,
  rooms: z.array(ChannelRoom),
  notes: z.string(),
});

export type ChannelBooking = z.infer<typeof ChannelBooking>;

/** The refusal that stopped a booking applying: its error code, message and data. */
export const BookingIssue = z.object({
  code: z.string(),
  message: z.string(),
  data: z.record(z.string(), z.unknown()).optional(),
});

export type BookingIssue = z.infer<typeof BookingIssue>;

/** The OTA bookings a connection took, one row per booking holding its latest revision. */
export const channelBookings = table(
  'channel_bookings',
  {
    ...base(),
    connectionId: text().notNull(),
    /** The booking's id in the channel manager, shared by all its revisions. */
    externalId: text().notNull(),
    revisionId: text().notNull(),
    /** Applied revisions superseded by later deliveries of this booking. */
    previousAppliedIds: text().array().notNull().default([]),
    revisedAt: timestamp({ withTimezone: true }).notNull(),
    ota: text().notNull(),
    otaReference: text().notNull(),
    status: text({ enum: BOOKING_STATUSES }).notNull(),
    state: text({ enum: BOOKING_STATES }).notNull().default('received'),
    /** Why it needs attention, as the refusal PMS gave, so the page can say it in the member's language. */
    issue: jsonb().$type<BookingIssue>(),
    booking: jsonb().$type<ChannelBooking>().notNull(),
    /** The revision as it came, for support; emptied after 30 days. */
    raw: jsonb(),
    /** Core's customer for the guest, found once so a retry doesn't make another. */
    customerId: text(),
    appliedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex('pms_channel_bookings_org_connection_external_key').on(
      t.orgId,
      t.connectionId,
      t.externalId,
    ),
    index('pms_channel_bookings_org_created_idx').on(t.orgId, t.createdAt.desc(), t.id.desc()),
    index('pms_channel_bookings_org_state_idx').on(t.orgId, t.state),
    unique('pms_channel_bookings_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'pms_channel_bookings_connection_fk',
      columns: [t.orgId, t.connectionId],
      foreignColumns: [channelConnections.orgId, channelConnections.id],
    }),
  ],
);
