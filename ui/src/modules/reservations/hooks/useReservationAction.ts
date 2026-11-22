import { useOpenRecord } from 'erxes-ui';
import { useAtom, useSetAtom } from 'jotai';
import { useEffect, useState } from 'react';
import { reservationActionState } from '@/reservations/states/reservationAction.ts';
import type { ReservationAction } from '@/reservations/types/changes.ts';
import { RECORDS } from '~/lib/records.ts';

export const useOpenReservationAction = () => {
  const { open } = useOpenRecord();
  const request = useSetAtom(reservationActionState);

  return (reservationId: string, action: ReservationAction) => {
    request({ reservationId, action });
    open({ contentType: RECORDS.reservation.type, contentId: reservationId, tab: 'detail' });
  };
};

export const useRequestedReservationAction = (reservationId: string) => {
  const [request, setRequest] = useAtom(reservationActionState);
  const match = request?.reservationId === reservationId ? request : null;
  const [selected, setSelected] = useState(match);

  if (match && match !== selected) setSelected(match);

  useEffect(() => {
    if (match) setRequest((current) => (current === match ? null : current));
  }, [match, setRequest]);

  return {
    action: selected?.action,
    clear: () => setSelected(null),
  };
};
