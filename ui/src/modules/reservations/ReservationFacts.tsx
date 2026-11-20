import { contactQueries } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { ContactLink, PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, DayText, GuestName, Money, Stay, YesNo } from '~/components/Cells.tsx';
import { type Column, DataList } from '~/components/DataList.tsx';
import { DetailRow } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { ReservationDetail } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { CUSTOMER_TYPE } from '~/lib/records.ts';
import { daysBetween } from '@pms/api/dates';
import { useLabel } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';

interface Night {
  date: string;
  price: number;
  tax: number;
  currency: string;
}

const NIGHT_COLUMNS: Column<Night>[] = [
  { header: 'Night', cell: (row) => <DayText value={row.date} /> },
  { header: 'Price', cell: (row) => <Money amount={row.price} currency={row.currency} /> },
  { header: 'Tax', cell: (row) => <Money amount={row.tax} currency={row.currency} /> },
];

const usePropertyName = (id: string) => {
  const { data } = useQuery(orpc.property.list.queryOptions());

  return data?.items.find((property) => property.id === id)?.name ?? '';
};

export const Customer = ({ id, name }: { id: string | null; name: string | null }) =>
  id ? (
    <ContactLink contentType={CUSTOMER_TYPE} contentId={id} contacts={contactQueries} />
  ) : (
    <GuestName name={name} />
  );

const Booking = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();

  return (
    <PanelSection title={t('Booking')}>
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
    </PanelSection>
  );
};

const Dates = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');

  return (
    <PanelSection title={t('Stay')}>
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
        {reservation.roomNumber ?? t('Not assigned')}
      </DetailRow>
      <DetailRow label={t('Adults')} icon={FIELD_ICONS.occupancy}>
        {String(reservation.adults)}
      </DetailRow>
      <DetailRow label={t('Children')} icon={FIELD_ICONS.occupancy}>
        {String(reservation.children)}
      </DetailRow>
      <DetailRow label={t('Rate plan')} icon={FIELD_ICONS.ratePlan}>
        {reservation.price.ratePlanName}
      </DetailRow>
    </PanelSection>
  );
};

const Price = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const { price, currency } = reservation;
  const nights = price.nights.map((night) => ({ ...night, currency }));

  const money = (amount: number) => <Money amount={amount} currency={currency} />;

  return (
    <PanelSection title={t('Price')}>
      <div className="px-2 py-1 text-xs">
        <DataList rows={nights} columns={NIGHT_COLUMNS} empty={t('No nights')} />
      </div>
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
    </PanelSection>
  );
};

const StaySummary = ({ stay }: { stay: NonNullable<ReservationDetail['stay']> }) => {
  const { t } = useTranslation('pms');

  return (
    <PanelSection title={t('Check-in')}>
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
    </PanelSection>
  );
};

const Notes = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');

  return (
    <PanelSection title={t('Notes')}>
      <DetailRow label={t('Special requests')} icon={FIELD_ICONS.description}>
        {reservation.specialRequests}
      </DetailRow>
      <DetailRow label={t('Notes')} icon={FIELD_ICONS.note}>
        {reservation.notes}
      </DetailRow>
    </PanelSection>
  );
};

export const ReservationFacts = ({ reservation }: { reservation: ReservationDetail }) => (
  <>
    <Booking reservation={reservation} />
    <Dates reservation={reservation} />
    <Price reservation={reservation} />
    {reservation.stay && <StaySummary stay={reservation.stay} />}
    <Notes reservation={reservation} />
  </>
);
