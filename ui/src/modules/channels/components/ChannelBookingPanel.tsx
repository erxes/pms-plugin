import { IconCalendarEvent, IconPlugConnected, IconRefresh } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { type TRecordSlotProps, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type DetailAction, WithActions } from '~/components/Actions.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { Money, RowButton, Stay } from '~/components/Cells.tsx';
import { DetailRow, DetailSection, Loaded, PanelTitle } from '~/components/Panel.tsx';
import { RecordRow } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { BookingFacts } from '@/channels/components/BookingFacts.tsx';
import { useChannel } from '@/channels/hooks/useChannel.ts';
import { useChannelBooking } from '@/channels/hooks/useChannelBooking.ts';
import type { ChannelBooking } from '@/channels/types/channel.ts';
import { bookingName } from '@/channels/utils/bookingName.ts';

type Props = { booking: ChannelBooking };

export const ChannelBookingTitle = ({ contentId }: TRecordSlotProps) => {
  const query = useChannelBooking(contentId);

  return (
    <PanelTitle loading={query.isPending} error={query.error} status={query.data?.state}>
      {query.data && bookingName(query.data)}
    </PanelTitle>
  );
};

/** Applies a booking that needs attention again, once its cause is fixed. */
const useRetry = (booking: ChannelBooking): DetailAction[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const retry = useMutation(orpc.channelBooking.retry.mutationOptions(useAfterChange()));

  return [
    {
      key: 'retry',
      label: t('Retry'),
      icon: IconRefresh,
      hidden: booking.state !== 'needs_attention' || retry.isPending || !can('pms.channel.manage'),
      run: () => retry.mutate({ id: booking.id }),
    },
  ];
};

/** The reservations the booking made, and the connection it came through. */
const Made = ({ booking }: Props) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const channel = useChannel(booking.connectionId);

  return (
    <DetailSection title={t('In PMS')} icon={IconCalendarEvent}>
      <DetailRow label={t('Connection')} icon={IconPlugConnected}>
        <RowButton
          onClick={() =>
            open({ contentType: RECORDS.channel.type, contentId: booking.connectionId })
          }
        >
          {channel.data?.propertyName ?? t('Channel connection')}
        </RowButton>
      </DetailRow>
      {booking.reservations.length > 0 && (
        <ul className="divide-y">
          {booking.reservations.map((reservation) => (
            <RecordRow
              key={reservation.id}
              contentType={RECORDS.reservation.type}
              contentId={reservation.id}
              name={reservation.number}
              amount={<Money amount={reservation.totalAmount} currency={reservation.currency} />}
              status={<StatusBadge status={reservation.status} />}
              date={<Stay checkIn={reservation.checkIn} checkOut={reservation.checkOut} />}
            />
          ))}
        </ul>
      )}
    </DetailSection>
  );
};

const Detail = ({ booking }: Props) => (
  <WithActions
    actions={useRetry(booking)}
    top={<RecordNotes subject={{ type: 'channel_booking', id: booking.id }} />}
  >
    <BookingFacts booking={booking} />
    <Made booking={booking} />
  </WithActions>
);

export const ChannelBookingDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useChannelBooking(contentId)}>{(booking) => <Detail booking={booking} />}</Loaded>
);
