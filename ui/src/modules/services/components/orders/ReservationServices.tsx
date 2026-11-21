import type { TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Loaded } from '~/components/Panel.tsx';
import { AddRow, Note } from '~/components/RecordRows.tsx';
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

  return (
    <TabBody>
      <OrderRows of={{ reservationId: reservation.id }} nameOf={orderName} />
      {can('pms.service.work') &&
        (inHouse ? (
          <AddRow
            recordType={RECORDS.serviceOrder.type}
            defaults={{ reservationId: reservation.id }}
          >
            {t('Order a service')}
          </AddRow>
        ) : (
          <Note>{t('Services are ordered while the guest is checked in')}</Note>
        ))}
    </TabBody>
  );
};

export const ReservationServices = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useReservation(contentId)}>
    {(reservation) => <Orders reservation={reservation} />}
  </Loaded>
);
