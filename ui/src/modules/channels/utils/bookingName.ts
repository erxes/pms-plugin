import type { ChannelBookingListed } from '@/channels/types/channel.ts';
import { otaName } from '@/channels/utils/otaNames.ts';

/** The OTA and the number the guest knows, as "Trip.com 1128890452". */
export const bookingName = (
  booking: Pick<ChannelBookingListed, 'ota' | 'otaReference' | 'externalId' | 'booking'>,
) =>
  `${otaName(booking.ota, booking.booking.otaName)} ${booking.otaReference || booking.externalId}`;
