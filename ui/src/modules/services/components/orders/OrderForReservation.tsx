import { Loaded } from '~/components/Panel.tsx';
import { useReservation } from '@/reservations/hooks/useReservation.ts';
import type { OrderDraft } from '@/services/types/orders.ts';
import { OrderForm } from './OrderForm.tsx';

export const OrderForReservation = ({
  reservationId,
  ...draft
}: OrderDraft & { reservationId: string }) => (
  <Loaded query={useReservation(reservationId)}>
    {(reservation) => <OrderForm stay={reservation} {...draft} />}
  </Loaded>
);
