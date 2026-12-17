import { Reconciliation } from './Reconciliation.tsx';
import { IconCalendarEvent } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '~/components/Cells.tsx';
import { RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { TabBody } from '~/components/TabBody.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { bookingName } from '@/channels/utils/bookingName.ts';

/** The bookings a connection's OTAs sent, newest first. */
export const ChannelBookings = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');

  const bookings = useInfiniteQuery(
    orpc.channelBooking.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ connectionId: contentId, cursor }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = bookings.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <TabBody>
      <Reconciliation key={contentId} connectionId={contentId} />
      <RecordRows
        loading={bookings.isPending}
        error={bookings.error}
        empty={rows.length === 0 && t('no-channel-bookings', 'No OTA has sent a booking yet')}
        icon={IconCalendarEvent}
        hint={t('no-channel-bookings-hint', 'They come in here once the connection is active.')}
      >
        {rows.map((booking) => (
          <RecordRow
            key={booking.id}
            contentType={RECORDS.channelBooking.type}
            contentId={booking.id}
            name={bookingName(booking)}
            status={<StatusBadge status={booking.state} />}
            date={<DateTimeText value={booking.revisedAt} />}
          />
        ))}
      </RecordRows>
      {bookings.hasNextPage && (
        <Button
          variant="secondary"
          disabled={bookings.isFetchingNextPage}
          onClick={() => void bookings.fetchNextPage()}
        >
          {t('Show more')}
        </Button>
      )}
    </TabBody>
  );
};
