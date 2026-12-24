import { skipToken, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { orpc } from '~/orpc.ts';
import { isWaiting } from '@/folios/utils/paymentValues.ts';
import type { CheckRecord } from '@/restaurant/types.ts';

/**
 * The QR code a billed check's own folio still waits on, left by a till that was closed or
 * reloaded: it is paid or cancelled before any other money is taken. `loading` holds the payment
 * back until that is known.
 */
export const useOpenQr = (check: Pick<CheckRecord, 'folioId' | 'reservationId'>) => {
  const id = check.reservationId ? null : check.folioId;
  // Billed on this screen, the folio has no earlier code to wait for.
  const [resumed] = useState(Boolean(id));
  const folio = useQuery(orpc.folio.get.queryOptions({ input: id ? { id } : skipToken }));

  return {
    qr: folio.data?.payments.find(
      (payment) => payment.method === 'invoice' && isWaiting(payment.status),
    ),
    loading: resumed && !folio.isFetchedAfterMount,
    error: resumed ? folio.error : null,
  };
};

export type OpenQr = NonNullable<ReturnType<typeof useOpenQr>['qr']>;
