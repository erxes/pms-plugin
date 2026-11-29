import {
  IconArrowsLeftRight,
  IconCalendarEvent,
  IconClipboardCheck,
  IconHistory,
  IconPlugConnected,
} from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { RECORDS } from '~/lib/records.ts';
import { slot } from '~/lib/slot.ts';

const channel = () => import('@/channels/components/ChannelPanel.tsx');
const booking = () => import('@/channels/components/ChannelBookingPanel.tsx');

export const CHANNEL_RECORDS: NonNullable<IUIConfig['recordTypes']> = [
  {
    contentType: RECORDS.channel.type,
    title: 'Channel connection',
    icon: IconPlugConnected,
    detailPath: RECORDS.channel.path,
    Title: slot(channel, (loaded) => loaded.ChannelTitle),
    Detail: slot(channel, (loaded) => loaded.ChannelDetail),
    New: slot(
      () => import('@/channels/components/ChannelConnect.tsx'),
      (loaded) => loaded.ChannelNew,
    ),
    tabs: [
      {
        value: 'mapping',
        label: 'Mapping',
        icon: IconArrowsLeftRight,
        component: slot(
          () => import('@/channels/components/ChannelMapping.tsx'),
          (loaded) => loaded.ChannelMapping,
        ),
      },
      {
        value: 'listing',
        label: 'Listing',
        icon: IconClipboardCheck,
        component: slot(
          () => import('@/channels/components/ChannelListing.tsx'),
          (loaded) => loaded.ChannelListing,
        ),
      },
      {
        value: 'bookings',
        label: 'Bookings',
        icon: IconCalendarEvent,
        component: slot(
          () => import('@/channels/components/ChannelBookings.tsx'),
          (loaded) => loaded.ChannelBookings,
        ),
      },
      {
        value: 'log',
        label: 'Log',
        icon: IconHistory,
        component: slot(
          () => import('@/channels/components/ChannelLog.tsx'),
          (loaded) => loaded.ChannelLog,
        ),
      },
    ],
    activity: RECORDS.channel.timeline,
  },
  {
    contentType: RECORDS.channelBooking.type,
    title: 'OTA booking',
    icon: IconCalendarEvent,
    detailPath: RECORDS.channelBooking.path,
    Title: slot(booking, (loaded) => loaded.ChannelBookingTitle),
    Detail: slot(booking, (loaded) => loaded.ChannelBookingDetail),
  },
];

/** Settings › Integrations › Channex: core draws the page, PMS the key form under Overview. */
export const CHANNEL_INTEGRATIONS: NonNullable<IUIConfig['integrations']> = [
  {
    key: 'channex',
    icon: IconPlugConnected,
    tabs: [
      {
        value: 'overview',
        label: 'Overview',
        component: slot(
          () => import('@/channels/components/ChannexKey.tsx'),
          (loaded) => loaded.ChannexKey,
        ),
      },
    ],
  },
];
