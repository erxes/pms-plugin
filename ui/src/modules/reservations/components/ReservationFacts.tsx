import { BalanceRow } from '@/folios/components/BalanceRow.tsx';
import { CANCELLED_ONLINE, otaOfReason } from '@pms/api/cancel-reasons';
import { daysBetween } from '@pms/api/dates';
import { useQuery } from '@tanstack/react-query';
import { Button, Collapsible, useFormat, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money, Stay, YesNo } from '~/components/Cells.tsx';
import { DetailRow, DetailSection } from '~/components/Panel.tsx';
import { Section } from '~/components/Section.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { shownStatus } from '@/reservations/utils/holdStatus.ts';
import type { ReservationDetail } from '~/lib/api.ts';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { CustomerName } from '@/guests/components/CustomerName.tsx';
import { GroupPanel } from './groups/GroupPanel.tsx';
import { CompanyFact } from './CompanyRow.tsx';
import { OtaBookingRow } from '@/channels/components/OtaBookingRow.tsx';
import { ReservationTags } from './ReservationTags.tsx';

const usePropertyName = (id: string) => {
  const { data } = useQuery(orpc.property.list.queryOptions());

  return data?.items.find((property) => property.id === id)?.name ?? '';
};

/** Why a reservation was cancelled: PMS's own reasons in the member's language, a typed one as typed. */
const CancelReason = ({ reason }: { reason: string }) => {
  const { t } = useTranslation('pms');
  const ota = otaOfReason(reason);

  if (reason === CANCELLED_ONLINE) return t('Cancelled by the guest on the website');

  return ota ? t('Cancelled on {{ota}}', { ota }) : reason;
};

const Booking = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const propertyName = usePropertyName(reservation.propertyId);
  const valueName = useLabel();

  return (
    <DetailSection title={t('Booking')}>
      <DetailRow label={t('Status')} icon={FIELD_ICONS.status}>
        <StatusBadge status={shownStatus(reservation)} />
      </DetailRow>
      <ReservationTags reservation={reservation} />
      {reservation.awaitingTransfer && (
        <DetailRow label={t('Payment')} icon={FIELD_ICONS.paymentMethod}>
          {t('awaiting-transfer', 'Awaiting bank transfer: reference {{number}}', {
            number: reservation.number,
          })}
        </DetailRow>
      )}
      {propertyName && (
        <DetailRow label={t('Property')} icon={FIELD_ICONS.property}>
          {propertyName}
        </DetailRow>
      )}
      {(reservation.customerId ?? reservation.customerName) && (
        <DetailRow label={t('Booked by')} icon={FIELD_ICONS.customer}>
          <CustomerName id={reservation.customerId} name={reservation.customerName} />
        </DetailRow>
      )}
      <DetailRow label={t('Channel')} icon={FIELD_ICONS.type}>
        {valueName(reservation.channel)}
      </DetailRow>
      <DetailRow label={t('Adults')} icon={FIELD_ICONS.occupancy}>
        {format.number(reservation.adults)}
      </DetailRow>
      {reservation.children > 0 && (
        <DetailRow label={t('Children')} icon={FIELD_ICONS.occupancy}>
          {format.number(reservation.children)}
        </DetailRow>
      )}
      {reservation.groupName && (
        <DetailRow label={t('Group')} icon={FIELD_ICONS.guests}>
          {reservation.groupName}
        </DetailRow>
      )}
      <CompanyFact id={reservation.companyId} />
      {reservation.externalReference && (
        <DetailRow label={t('Reference')} icon={FIELD_ICONS.code}>
          {reservation.externalReference}
        </DetailRow>
      )}
      <OtaBookingRow id={reservation.channelBookingId} />
      {reservation.status === 'pending' && (
        <DetailRow
          label={reservation.holdExpired ? t('Hold expired') : t('Held until')}
          icon={FIELD_ICONS.time}
        >
          {reservation.heldUntil ? (
            <DateTimeText propertyId={reservation.propertyId} value={reservation.heldUntil} />
          ) : (
            t('Not held')
          )}
        </DetailRow>
      )}
      {reservation.status === 'cancelled' && reservation.cancelReason && (
        <DetailRow label={t('Reason')} icon={FIELD_ICONS.note}>
          <CancelReason reason={reservation.cancelReason} />
        </DetailRow>
      )}
    </DetailSection>
  );
};

const Balance = ({ folio }: { folio: ReservationDetail['folio'] }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open, canOpen } = useOpenRecord();

  if (!can('pms.folio.view')) return null;

  return (
    <BalanceRow balance={folio.totals.balance} currency={folio.currency}>
      {canOpen && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => open({ contentType: RECORDS.folio.type, contentId: folio.id })}
        >
          {t('Open the folio')}
        </Button>
      )}
    </BalanceRow>
  );
};

const StayOverview = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { can } = useAccess();
  const { roomId, roomNumber, checkIn, checkOut, specialRequests } = reservation;

  const room = useQuery({
    ...orpc.room.get.queryOptions({ input: { id: roomId ?? '' } }),
    enabled: Boolean(roomId) && can('pms.property.view'),
  });

  return (
    <div className="mx-3 mt-2">
      <Section title={t('Stay')}>
        <div className="flex min-w-0 flex-col px-3 py-2">
          <DetailRow label={t('Guest')} icon={FIELD_ICONS.guests}>
            <CustomerName id={reservation.guestId} name={reservation.guestName} />
          </DetailRow>
          <DetailRow label={t('Dates')} icon={FIELD_ICONS.date}>
            <Stay checkIn={checkIn} checkOut={checkOut} />
            <span className="text-xs text-muted-foreground">
              {t('Nights')} {format.number(daysBetween(checkIn, checkOut))}
            </span>
          </DetailRow>
          <DetailRow label={t('Room')} icon={FIELD_ICONS.room}>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">{roomNumber ?? t('Not assigned')}</span>
                {room.data && <StatusBadge status={room.data.state} />}
              </span>
              <span className="text-xs text-muted-foreground">{reservation.roomTypeName}</span>
            </span>
          </DetailRow>
          <Balance folio={reservation.folio} />
          {specialRequests && (
            <DetailRow label={t('Requests')} icon={FIELD_ICONS.priority}>
              <span className="rounded-xs border-s-2 border-warning bg-warning/10 px-2 py-1 whitespace-pre-wrap">
                {specialRequests}
              </span>
            </DetailRow>
          )}
        </div>
      </Section>
    </div>
  );
};

const PriceBreakdown = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const { price, currency } = reservation;
  const format = useFormat();
  const money = (amount: number) => <Money amount={amount} currency={currency} />;

  return (
    <>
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
      <DetailRow label={t('Deposit')} icon={FIELD_ICONS.amount}>
        {money(reservation.depositAmount)}
      </DetailRow>
    </>
  );
};

const Price = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');

  return (
    <DetailSection title={t('Price')}>
      <DetailRow label={t('Total')} icon={FIELD_ICONS.amount}>
        <Money amount={reservation.price.total} currency={reservation.currency} />
      </DetailRow>
      <DetailRow label={t('Rate plan')} icon={FIELD_ICONS.ratePlan}>
        {reservation.price.ratePlanName}
      </DetailRow>
      <Collapsible>
        <Collapsible.Trigger render={<Button variant="ghost" size="sm" />}>
          <Collapsible.TriggerIcon aria-hidden />
          {t('Price breakdown')}
        </Collapsible.Trigger>
        <Collapsible.Panel>
          <PriceBreakdown reservation={reservation} />
        </Collapsible.Panel>
      </Collapsible>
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
        <DateTimeText propertyId={stay.propertyId} value={stay.checkedInAt} />
      </DetailRow>
      {stay.checkedOutAt && (
        <DetailRow label={t('Checked out')} icon={FIELD_ICONS.time}>
          <DateTimeText propertyId={stay.propertyId} value={stay.checkedOutAt} />
        </DetailRow>
      )}
      <DetailRow label={t('ID checked')} icon={FIELD_ICONS.document}>
        <YesNo value={stay.idVerified} />
      </DetailRow>
    </DetailSection>
  );
};

export const ReservationFacts = ({ reservation }: { reservation: ReservationDetail }) => (
  <>
    <StayOverview reservation={reservation} />
    {reservation.groupId && <GroupPanel reservation={reservation} groupId={reservation.groupId} />}
    <Booking reservation={reservation} />
    {reservation.stay && <StaySummary stay={reservation.stay} />}
    <Price reservation={reservation} />
  </>
);
