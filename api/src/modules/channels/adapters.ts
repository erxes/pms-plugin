import type { CHANNEL_ADAPTERS } from '#/db/schema/channels.ts';
import type { ChannelAdapter } from './adapter.ts';
import { pushAvailability, pushRates } from './channex/ari.ts';
import { ack, booking, bookings, feed, inbound, revision } from './channex/bookings.ts';
import {
  channelScreen,
  channels,
  createProperty,
  createRatePlan,
  createRoomType,
  products,
  properties,
  subscribe,
} from './channex/properties.ts';

const channex: ChannelAdapter = {
  properties,
  createProperty,
  createRoomType,
  createRatePlan,
  products,
  subscribe,
  pushAvailability,
  pushRates,
  feed,
  revision,
  booking,
  bookings,
  ack,
  channels,
  channelScreen,
  inbound,
};

/** The channel managers PMS talks to, by `pms_channel_accounts.adapter`. */
export const ADAPTERS: Record<(typeof CHANNEL_ADAPTERS)[number], ChannelAdapter> = { channex };
