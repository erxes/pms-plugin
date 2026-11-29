import { IconPlugConnected } from '@tabler/icons-react';
import { useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowButton } from '~/components/Cells.tsx';
import { DetailRow } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { RECORDS } from '~/lib/records.ts';
import { useChannelBooking } from '@/channels/hooks/useChannelBooking.ts';
import { bookingName } from '@/channels/utils/bookingName.ts';

const Row = ({ id }: { id: string }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const booking = useChannelBooking(id);

  return (
    <DetailRow label={t('OTA booking')} icon={IconPlugConnected}>
      <RowButton onClick={() => open({ contentType: RECORDS.channelBooking.type, contentId: id })}>
        {booking.data ? bookingName(booking.data) : t('OTA booking')}
      </RowButton>
    </DetailRow>
  );
};

/** The OTA booking a reservation came from, for members who can see channel bookings. */
export const OtaBookingRow = ({ id }: { id: string | null }) => {
  const { can } = useAccess();

  return id && can('pms.channel.view') ? <Row id={id} /> : null;
};
