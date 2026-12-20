import { useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, GuestName, Money, RowButton } from '~/components/Cells.tsx';
import { DetailRow, DetailSection } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';
import { RECORDS } from '~/lib/records.ts';
import { useDurationText } from '@/services/hooks/menu/useServiceHoursText.ts';
import type { OrderDetailsProps } from '@/services/types/orders.ts';

export const OrderFacts = ({ order }: OrderDetailsProps) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const { can } = useAccess();
  const valueName = useLabel();
  const duration = useDurationText();

  return (
    <DetailSection title={t('Service order')}>
      <DetailRow label={t('Service')} icon={FIELD_ICONS.name}>
        {order.name}
      </DetailRow>
      <DetailRow label={t('Quantity')} icon={FIELD_ICONS.number}>
        {order.quantity}
      </DetailRow>
      <DetailRow label={t('Unit price')} icon={FIELD_ICONS.amount}>
        <Money amount={order.unitPrice} currency={order.currency} />
      </DetailRow>
      <DetailRow label={t('Amount')} icon={FIELD_ICONS.amount}>
        <Money amount={order.quantity * order.unitPrice} currency={order.currency} />
      </DetailRow>
      {order.chargedAmount !== null && (
        <DetailRow label={t('Charged')} icon={FIELD_ICONS.folio}>
          <Money amount={order.chargedAmount} currency={order.currency} />
        </DetailRow>
      )}
      <DetailRow label={t('Requested start')} icon={FIELD_ICONS.time}>
        {order.wantedAt && <DateTimeText value={order.wantedAt} timezone={order.timezone} />}
      </DetailRow>
      <DetailRow label={t('Duration')} icon={FIELD_ICONS.time}>
        {duration(order.durationMinutes)}
      </DetailRow>
      {order.wantedAt && order.durationMinutes && (
        <DetailRow label={t('Expected end')} icon={FIELD_ICONS.time}>
          <DateTimeText
            value={new Date(order.wantedAt.getTime() + order.durationMinutes * 60_000)}
            timezone={order.timezone}
          />
        </DetailRow>
      )}
      <DetailRow label={t('Note')} icon={FIELD_ICONS.note}>
        {order.note}
      </DetailRow>
      <DetailRow label={t('Reservation')} icon={FIELD_ICONS.reservation}>
        {can('pms.reservation.view') ? (
          <RowButton
            onClick={() =>
              open({ contentType: RECORDS.reservation.type, contentId: order.reservationId })
            }
          >
            {order.reservationNumber}
          </RowButton>
        ) : (
          order.reservationNumber
        )}
      </DetailRow>
      <DetailRow label={t('Guest')} icon={FIELD_ICONS.customer}>
        <GuestName name={order.guestName} />
      </DetailRow>
      <DetailRow label={t('Room')} icon={FIELD_ICONS.room}>
        {order.roomNumber}
      </DetailRow>
      <DetailRow label={t('Property')} icon={FIELD_ICONS.property}>
        {order.propertyName}
      </DetailRow>
      <DetailRow label={t('Ordered by')} icon={FIELD_ICONS.type}>
        {valueName(order.channel)}
      </DetailRow>
    </DetailSection>
  );
};
