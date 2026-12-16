import type { ChannelBooking } from '#/db/schema/channelBookings.ts';
import type { CHANNEL_ENVIRONMENTS } from '#/db/schema/channels.ts';
import type { PROPERTY_TYPES } from '#/db/schema/property.ts';

/** How far ahead PMS sells on the channels, in nights. Channex keeps 500 by default. */
export const HORIZON_DAYS = 500;

/** The header a channel manager sends back on every webhook call, holding the connection's secret. */
export const SECRET_HEADER = 'x-pms-secret';

/** retry: try again later. refused: the request was wrong. unauthorized: the key was. */
export type Failure = 'retry' | 'refused' | 'unauthorized';

/** A channel manager refused a call or could not be reached. */
export class ChannelError extends Error {
  readonly result: Failure;
  readonly status: number | null;
  /** Seconds the channel manager asked PMS to wait, from its Retry-After header. */
  readonly retryAfter: number | null;

  constructor(
    message: string,
    result: Failure,
    status: number | null = null,
    retryAfter: number | null = null,
  ) {
    super(message);
    this.name = 'ChannelError';
    this.result = result;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export interface Account {
  environment: (typeof CHANNEL_ENVIRONMENTS)[number];
  key: string;
}

export interface Listed {
  externalId: string;
  name: string;
}

export interface PropertyFacts {
  name: string;
  type: (typeof PROPERTY_TYPES)[number];
  currency: string;
  timezone: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  latitude: number | null;
  longitude: number | null;
}

export interface RoomTypeFacts {
  externalPropertyId: string;
  name: string;
  rooms: number;
  maxAdults: number;
  maxChildren: number;
  baseOccupancy: number;
}

export interface RatePlanFacts {
  externalPropertyId: string;
  externalRoomTypeId: string;
  name: string;
  currency: string;
  occupancy: number;
}

export interface Products {
  roomTypes: Listed[];
  ratePlans: (Listed & { roomTypeExternalId: string | null })[];
}

/** Rooms for sale on each night from `from` to `to`, both included. */
export interface AvailabilityRun {
  externalId: string;
  from: string;
  to: string;
  available: number;
}

/** One night of an OTA rate: a price in minor units, or null when it has none and is closed. */
export interface RateNight {
  rate: number | null;
  stopSell: boolean;
  closedToArrival: boolean;
  closedToDeparture: boolean;
  minStay: number;
  maxStay: number | null;
}

/**
 * Nights from `from` to `to` and the fields of theirs that changed: Channex wants only those,
 * so a run carries every field only when the channel manager has none of them yet.
 */
export type RateRun = Partial<RateNight> & { externalId: string; from: string; to: string };

/** A value the channel manager accepted the call for but refused to store. */
export interface Refusal {
  externalId: string;
  from: string;
  to: string;
  reason: string;
}

/** What the channel manager answered a push: its id for the call, and the values it refused. */
export interface PushAnswer {
  taskId: string | null;
  refusals: Refusal[];
}

/** A booking as the channel manager sent it, read and raw. */
export interface Revision {
  booking: ChannelBooking;
  raw: Record<string, unknown>;
}

export interface Channel {
  code: string;
  name: string;
  active: boolean;
}

export interface Hook {
  externalPropertyId: string;
  url: string;
  secret: string;
}

export interface Screen {
  externalPropertyId: string;
  username: string;
  language: string;
}

/** What the channel manager's webhook said: a booking to fetch, or something to log. */
export type Inbound =
  | { kind: 'booking'; revisionId: string; externalPropertyId: string | null }
  | { kind: 'notice'; event: string; externalPropertyId: string | null; text: string };

/** One channel manager. The PMS types go in and come out; its wire format stays inside. */
export interface ChannelAdapter {
  /** The account's properties. A wrong key throws `unauthorized`. */
  properties(account: Account): Promise<Listed[]>;
  createProperty(account: Account, facts: PropertyFacts): Promise<string>;
  createRoomType(account: Account, facts: RoomTypeFacts): Promise<string>;
  createRatePlan(account: Account, facts: RatePlanFacts): Promise<string>;
  products(account: Account, externalPropertyId: string): Promise<Products>;
  /** Asks for bookings to be posted to `url` with the secret; returns the webhook's id. */
  subscribe(account: Account, hook: Hook): Promise<string>;
  pushAvailability(
    account: Account,
    externalPropertyId: string,
    runs: AvailabilityRun[],
  ): Promise<PushAnswer>;
  pushRates(
    account: Account,
    externalPropertyId: string,
    currency: string,
    runs: RateRun[],
  ): Promise<PushAnswer>;
  /** Revisions not acknowledged yet, oldest first. */
  feed(account: Account): Promise<Revision[]>;
  revision(account: Account, revisionId: string): Promise<Revision>;
  /** Each booking's newest revision, for those arriving from `from` to `to` (days, inclusive). */
  booking(account: Account, id: string): Promise<Revision | null>;
  bookings(
    account: Account,
    externalPropertyId: string,
    range: { from: string; to: string },
  ): Promise<Revision[]>;
  ack(account: Account, revisionId: string): Promise<void>;
  /** The OTAs the property is connected to. */
  channels(account: Account, externalPropertyId: string): Promise<Channel[]>;
  /** A single-use address of the screen where the hotel connects its OTAs. */
  channelScreen(account: Account, screen: Screen): Promise<string>;
  inbound(body: unknown): Inbound | null;
}
