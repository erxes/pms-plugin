import type { TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Loaded } from '~/components/Panel.tsx';
import { AddRow } from '~/components/RecordRows.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { ReservationDetail } from '~/lib/api.ts';
import { RECORDS } from '~/lib/records.ts';
import { useReservation } from '@/reservations/hooks/useReservation.ts';
import { OrderRows } from './OrderRows.tsx';
import { orderName } from '@/services/utils/serviceOrder.ts';
import { TabBody } from '~/components/TabBody.tsx';

const Orders = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const inHouse = reservation.status === 'checked_in';
  const canOrder = can('pms.service.work');

  return (
    <TabBody>
      <OrderRows
        of={{ propertyId: reservation.propertyId, reservationId: reservation.id }}
        nameOf={orderName}
        hint={t('stay-services-hint', 'Services the guest orders during the stay show here.')}
        note={
          canOrder && !inHouse ? t('Services are ordered while the guest is checked in') : undefined
        }
      />
      {canOrder && inHouse && (
        <AddRow recordType={RECORDS.serviceOrder.type} defaults={{ reservationId: reservation.id }}>
          {t('Order a service')}
        </AddRow>
      )}
    </TabBody>
  );
};

export const ReservationServices = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useReservation(contentId)}>
    {(reservation) => <Orders reservation={reservation} />}
  </Loaded>
);
