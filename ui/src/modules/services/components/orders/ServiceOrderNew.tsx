import type { TRecordDraftProps } from 'erxes-ui';
import { stringOf } from '~/lib/form.ts';
import { useProperty } from '~/lib/property.tsx';
import { OrderForInHouseGuest } from './OrderForInHouseGuest.tsx';
import { OrderForReservation } from './OrderForReservation.tsx';

/** A service order is for a stay: a reservation's Services tab names it, the Service orders page asks. */
export const ServiceOrderNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const reservationId = stringOf(defaults.reservationId);
  const { property } = useProperty();

  return reservationId ? (
    <OrderForReservation reservationId={reservationId} onCreated={onCreated} onCancel={onCancel} />
  ) : (
    <OrderForInHouseGuest
      propertyId={stringOf(defaults.propertyId) ?? property?.id}
      onCreated={onCreated}
      onCancel={onCancel}
    />
  );
};
