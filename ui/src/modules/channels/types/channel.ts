import type { Inputs, Outputs } from '~/lib/api.ts';

export type ChannelListed = Outputs['channel']['list'][number];

export type ChannelDetail = Outputs['channel']['get'];

export type ChannelProducts = Outputs['channel']['products'];

export type ChannelMessage = Outputs['channel']['messages']['items'][number];

export type ChannelBooking = Outputs['channelBooking']['get'];

export type ChannelBookingListed = Outputs['channelBooking']['list']['items'][number];

export type ListingIssue = Outputs['channelListing']['validate']['issues'][number];

export type ListingPack = Outputs['channelListing']['pack'];

export type ChannelMap = Inputs['channel']['map'];

export type ChannelAccount = NonNullable<Outputs['channel']['account']>;
