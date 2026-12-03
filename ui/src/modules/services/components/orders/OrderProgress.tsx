import { useTranslation } from 'react-i18next';
import { IconChefHat } from '@tabler/icons-react';
import { DateTimeText } from '~/components/Cells.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { DetailRow, DetailSection } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { OrderDetailsProps } from '@/services/types/orders.ts';

export const OrderProgress = ({ order }: OrderDetailsProps) => {
  const { t } = useTranslation('pms');
  const time = FIELD_ICONS.time;

  return (
    <DetailSection title={t('Progress')}>
      {order.kitchenOutletName && (
        <DetailRow label={t('Kitchen')} icon={IconChefHat}>
          {order.kitchenOutletName}
        </DetailRow>
      )}
      <DetailRow label={t('Ordered')} icon={time}>
        <DateTimeText propertyId={order.propertyId} value={order.createdAt} />
      </DetailRow>
      <DetailRow label={t('Assignee')} icon={FIELD_ICONS.member}>
        <MemberName id={order.assigneeId} />
      </DetailRow>
      <DetailRow label={t('Accepted')} icon={time}>
        {order.acceptedAt && (
          <DateTimeText propertyId={order.propertyId} value={order.acceptedAt} />
        )}
      </DetailRow>
      {order.readyAt && (
        <DetailRow label={t('Ready for delivery')} icon={time}>
          <DateTimeText propertyId={order.propertyId} value={order.readyAt} />
        </DetailRow>
      )}
      <DetailRow label={t('Done')} icon={time}>
        {order.doneAt && <DateTimeText propertyId={order.propertyId} value={order.doneAt} />}
      </DetailRow>
      {order.status === 'cancelled' && (
        <>
          <DetailRow label={t('Cancelled')} icon={time}>
            {order.cancelledAt && (
              <DateTimeText propertyId={order.propertyId} value={order.cancelledAt} />
            )}
          </DetailRow>
          <DetailRow label={t('Reason')} icon={FIELD_ICONS.note}>
            {order.cancelReason}
          </DetailRow>
        </>
      )}
    </DetailSection>
  );
};
