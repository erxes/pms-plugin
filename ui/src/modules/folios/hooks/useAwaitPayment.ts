import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { isWaiting } from '@/folios/utils/paymentValues.ts';

/** How often a gateway payment is asked about while the guest's bank has not paid it. */
const POLL_MS = 3000;

/**
 * Asks the gateway about a payment every 3 seconds until the guest's bank pays it, then refetches
 * and calls `onPaid`. Asking stops once the payment is final or can't be asked about: the error
 * shows, with the way back to pay another way.
 */
export const useAwaitPayment = (paymentId: string, onPaid?: () => void) => {
  // Paid refetches, as the other payments do; still waiting refetches nothing.
  const { onSuccess: settled } = useAfterSave(onPaid);
  // The latest, so the timer is not set again on each render.
  const settledNow = useRef(settled);

  useEffect(() => {
    settledNow.current = settled;
  });

  const {
    mutate: refresh,
    data: checked,
    error,
  } = useMutation(orpc.payment.refresh.mutationOptions());

  const status = checked?.status;
  const waiting = isWaiting(status) && !error;

  useEffect(() => {
    if (!waiting) return undefined;

    const timer = setInterval(
      () =>
        refresh(
          { paymentId },
          { onSuccess: (payment) => payment.status === 'paid' && settledNow.current(payment) },
        ),
      POLL_MS,
    );

    return () => clearInterval(timer);
  }, [waiting, refresh, paymentId]);

  return { status, waiting, error };
};
