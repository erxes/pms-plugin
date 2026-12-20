import { IconAlertTriangle, IconBed, IconWorldShare } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money, Stay } from '~/components/Cells.tsx';
import { DetailRow, DetailSection } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useBookingIssueText } from '@/channels/hooks/useBookingIssueText.ts';
import type { ChannelBooking } from '@/channels/types/channel.ts';
import { otaName } from '@/channels/utils/otaNames.ts';

type Props = { booking: ChannelBooking };

/** What the OTA sent: who booked, what it costs, and who took the money. */
const Sent = ({ booking: row }: Props) => {
  const { t } = useTranslation('pms');
  const { booking } = row;
  const guest = [booking.guest.firstName, booking.guest.lastName].filter(Boolean).join(' ');

  return (
    <DetailSection title={t('OTA booking')} icon={IconWorldShare}>
      <DetailRow label={t('OTA')} icon={FIELD_ICONS.type}>
        {otaName(row.ota, booking.otaName)}
      </DetailRow>
      <DetailRow label={t('Reference')} icon={FIELD_ICONS.code}>
        {row.otaReference}
      </DetailRow>
      <DetailRow label={t('Status')} icon={FIELD_ICONS.status}>
        <StatusBadge status={row.status} />
      </DetailRow>
      <DetailRow label={t('Guest')} icon={FIELD_ICONS.customer}>
        {guest}
      </DetailRow>
      <DetailRow label={t('Email')} icon={FIELD_ICONS.email}>
        {booking.guest.email}
      </DetailRow>
      <DetailRow label={t('Phone')} icon={FIELD_ICONS.phone}>
        {booking.guest.phone}
      </DetailRow>
      <DetailRow label={t('Amount')} icon={FIELD_ICONS.amount}>
        <Money amount={booking.amount} currency={booking.currency} />
      </DetailRow>
      <DetailRow label={t('Commission')} icon={FIELD_ICONS.percent}>
        {booking.commission !== null && (
          <Money amount={booking.commission} currency={booking.currency} />
        )}
      </DetailRow>
      <DetailRow label={t('Paid')} icon={FIELD_ICONS.paymentMethod}>
        {booking.prepaid
          ? t('paid-to-ota', 'To the OTA, which pays the hotel')
          : t('paid-at-hotel', 'At the hotel')}
      </DetailRow>
      {booking.cancellationFee > 0 && (
        <DetailRow label={t('Cancellation fee')} icon={FIELD_ICONS.amount}>
          <Money amount={booking.cancellationFee} currency={booking.currency} />
        </DetailRow>
      )}
      <DetailRow label={t('Received')} icon={FIELD_ICONS.date}>
        <DateTimeText value={row.revisedAt} />
      </DetailRow>
      <DetailRow label={t('Notes')} icon={FIELD_ICONS.note}>
        {booking.notes}
      </DetailRow>
    </DetailSection>
  );
};

/** The rooms the booking holds, each with its stay, guests and price. */
const Rooms = ({ booking: { booking } }: Props) => {
  const { t } = useTranslation('pms');

  return (
    <DetailSection title={t('Rooms')} icon={IconBed}>
      {booking.rooms.map((room, index) => (
        <DetailRow
          key={`${room.checkIn}:${room.roomTypeExternalId ?? ''}:${String(index)}`}
          label={room.guestName || t('room-number', 'Room {{number}}', { number: index + 1 })}
          icon={FIELD_ICONS.room}
        >
          <span className={room.cancelled ? 'line-through' : undefined}>
            <Stay checkIn={room.checkIn} checkOut={room.checkOut} />
            {' · '}
            {t('booked-guests', '{{adults}} adults, {{children}} children', room)}
            {' · '}
            <Money amount={room.amount} currency={booking.currency} />
          </span>
        </DetailRow>
      ))}
    </DetailSection>
  );
};

/** Why the booking did not apply, while it needs attention. */
const Issue = ({ booking }: Props) => {
  const { t } = useTranslation('pms');
  const text = useBookingIssueText()(booking);

  if (!text) return null;

  return (
    <DetailSection title={t('Needs attention')} icon={IconAlertTriangle}>
      <p className="px-2 text-sm text-destructive-text">{text}</p>
    </DetailSection>
  );
};

export const BookingFacts = ({ booking }: Props) => (
  <>
    <Issue booking={booking} />
    <Sent booking={booking} />
    <Rooms booking={booking} />
  </>
);
