import { contactQueries, orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { ContactLink, useFormat, useRecordPanel } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, GuestName, Money, Stay, YesNo } from '~/components/Cells.tsx';
import { DetailRow, DetailSection } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { ReservationDetail } from '~/lib/api.ts';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { CUSTOMER_TYPE } from '~/lib/records.ts';
import { daysBetween } from '@pms/api/dates';
import { useLabel } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';

const usePropertyName = (id: string) => {
  const { data } = useQuery(orpc.property.list.queryOptions());

  return data?.items.find((property) => property.id === id)?.name ?? '';
};

export const Customer = ({ id, name }: { id: string | null; name: string | null }) => {
  const session = useQuery(core.auth.me.queryOptions({ staleTime: 60_000 }));
  const permissions = session.data?.permissions ?? [];

  return id && (permissions.includes('contacts.view') || permissions.includes('*')) ? (
    <ContactLink
      contentType={CUSTOMER_TYPE}
      contentId={id}
      contacts={contactQueries}
      placeholder={name ?? undefined}
    />
  ) : (
    <GuestName name={name} />
  );
};

const Booking = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();

  return (
    <DetailSection title={t('Booking')}>
      <DetailRow label={t('Status')} icon={FIELD_ICONS.status}>
        <StatusBadge status={reservation.status} />
      </DetailRow>
      <DetailRow label={t('Property')} icon={FIELD_ICONS.property}>
        {usePropertyName(reservation.propertyId)}
      </DetailRow>
      <DetailRow label={t('Booked by')} icon={FIELD_ICONS.customer}>
        {(reservation.customerId ?? reservation.customerName) && (
          <Customer id={reservation.customerId} name={reservation.customerName} />
        )}
      </DetailRow>
      <DetailRow label={t('Guest')} icon={FIELD_ICONS.guests}>
        <Customer id={reservation.guestId} name={reservation.guestName} />
      </DetailRow>
      <DetailRow label={t('Channel')} icon={FIELD_ICONS.type}>
        {valueName(reservation.channel)}
      </DetailRow>
      <DetailRow label={t('Group')} icon={FIELD_ICONS.guests}>
        {reservation.groupName}
      </DetailRow>
      <DetailRow label={t('Reference')} icon={FIELD_ICONS.code}>
        {reservation.externalReference}
      </DetailRow>
      {reservation.status === 'pending' && (
        <DetailRow label={t('Held until')} icon={FIELD_ICONS.time}>
          {reservation.heldUntil ? (
            <DateTimeText propertyId={reservation.propertyId} value={reservation.heldUntil} />
          ) : (
            t('Not held')
          )}
        </DetailRow>
      )}
      {reservation.cancelReason && (
        <DetailRow label={t('Reason')} icon={FIELD_ICONS.note}>
          {reservation.cancelReason}
        </DetailRow>
      )}
    </DetailSection>
  );
};

const Dates = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const panel = useRecordPanel();
  const { roomId, roomNumber, folio, currency } = reservation;

  const room = useQuery({
    ...orpc.room.get.queryOptions({ input: { id: roomId ?? '' } }),
    enabled: Boolean(roomId) && can('pms.property.view'),
  });

  return (
    <DetailSection title={t('Stay')}>
      <DetailRow label={t('Dates')} icon={FIELD_ICONS.date}>
        <Stay checkIn={reservation.checkIn} checkOut={reservation.checkOut} />
      </DetailRow>
      <DetailRow label={t('Nights')} icon={FIELD_ICONS.date}>
        {String(daysBetween(reservation.checkIn, reservation.checkOut))}
      </DetailRow>
      <DetailRow label={t('Room type')} icon={FIELD_ICONS.roomType}>
        {reservation.roomTypeName}
      </DetailRow>
      <DetailRow label={t('Room')} icon={FIELD_ICONS.room}>
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          {roomNumber ?? t('Not assigned')}
          {room.data && <StatusBadge status={room.data.state} />}
        </span>
      </DetailRow>
      {can('pms.folio.view') && (
        <DetailRow label={t('Balance')} icon={FIELD_ICONS.amount}>
          {panel ? (
            <button
              type="button"
              onClick={() => panel.setTab('folio')}
              className="font-medium hover:underline"
            >
              <Money amount={folio.totals.balance} currency={currency} />
            </button>
          ) : (
            <Money amount={folio.totals.balance} currency={currency} />
          )}
        </DetailRow>
      )}
      <DetailRow label={t('Adults')} icon={FIELD_ICONS.occupancy}>
        {String(reservation.adults)}
      </DetailRow>
      <DetailRow label={t('Children')} icon={FIELD_ICONS.occupancy}>
        {String(reservation.children)}
      </DetailRow>
      <DetailRow label={t('Rate plan')} icon={FIELD_ICONS.ratePlan}>
        {reservation.price.ratePlanName}
      </DetailRow>
    </DetailSection>
  );
};

const Price = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const { price, currency } = reservation;
  const format = useFormat();
  const money = (amount: number) => <Money amount={amount} currency={currency} />;

  return (
    <DetailSection title={t('Price')}>
      {price.nights.map((night) => (
        <DetailRow
          key={night.date}
          label={format.date(`${night.date}T00:00:00`)}
          icon={FIELD_ICONS.date}
        >
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            {money(night.price)}
            {night.tax > 0 && (
              <span className="text-muted-foreground">
                {`${t('Tax')} `}
                {money(night.tax)}
              </span>
            )}
          </span>
        </DetailRow>
      ))}
      <DetailRow label={t('Rooms')} icon={FIELD_ICONS.amount}>
        {money(price.roomTotal)}
      </DetailRow>
      <DetailRow label={t('Discount')} icon={FIELD_ICONS.percent}>
        {money(price.discount)}
      </DetailRow>
      <DetailRow
        label={price.taxIncluded ? t('Tax (included)') : t('Tax')}
        icon={FIELD_ICONS.amount}
      >
        {money(price.tax)}
      </DetailRow>
      <DetailRow label={t('Total')} icon={FIELD_ICONS.amount}>
        {money(price.total)}
      </DetailRow>
      <DetailRow label={t('Deposit')} icon={FIELD_ICONS.amount}>
        {money(reservation.depositAmount)}
      </DetailRow>
    </DetailSection>
  );
};

const StaySummary = ({ stay }: { stay: NonNullable<ReservationDetail['stay']> }) => {
  const { t } = useTranslation('pms');

  return (
    <DetailSection title={t('Check-in')}>
      <DetailRow label={t('Status')} icon={FIELD_ICONS.status}>
        <StatusBadge status={stay.status} />
      </DetailRow>
      <DetailRow label={t('Checked in')} icon={FIELD_ICONS.time}>
        {stay.checkedInAt && <DateTimeText propertyId={stay.propertyId} value={stay.checkedInAt} />}
      </DetailRow>
      <DetailRow label={t('Checked out')} icon={FIELD_ICONS.time}>
        {stay.checkedOutAt && (
          <DateTimeText propertyId={stay.propertyId} value={stay.checkedOutAt} />
        )}
      </DetailRow>
      <DetailRow label={t('ID checked')} icon={FIELD_ICONS.document}>
        <YesNo value={stay.idVerified} />
      </DetailRow>
      <DetailRow label={t('Notes')} icon={FIELD_ICONS.note}>
        {stay.notes}
      </DetailRow>
    </DetailSection>
  );
};

const Notes = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');

  return (
    <DetailSection title={t('Notes')}>
      <DetailRow label={t('Special requests')} icon={FIELD_ICONS.description}>
        {reservation.specialRequests}
      </DetailRow>
      <DetailRow label={t('Notes')} icon={FIELD_ICONS.note}>
        {reservation.notes}
      </DetailRow>
    </DetailSection>
  );
};

export const ReservationFacts = ({ reservation }: { reservation: ReservationDetail }) => (
  <>
    <Dates reservation={reservation} />
    <Booking reservation={reservation} />
    {(reservation.specialRequests || reservation.notes) && <Notes reservation={reservation} />}
    {reservation.stay && <StaySummary stay={reservation.stay} />}
    <Price reservation={reservation} />
  </>
);
