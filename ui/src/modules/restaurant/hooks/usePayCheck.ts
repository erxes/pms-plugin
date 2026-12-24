import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Outputs } from '~/lib/api.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { Tender } from '@/restaurant/components/pos/PayTender.tsx';
import { useRefreshChangedPrice } from './useRestaurant.ts';
import type { CheckRecord } from '@/restaurant/types.ts';
import { changeOf, leftToPay, owedOf, paymentsOf } from '@/restaurant/utils/pay.ts';

type Requested = Outputs['payment']['request'];

/**
 * What is on the folio already: the payments taken here, whose eBarimt receipts the confirmation
 * shows, the change of their tenders still to hand back, and the key the next payment goes with.
 */
const useTaken = () => {
  const [handedBack, setHandedBack] = useState(0);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [paymentIds, setPaymentIds] = useState<string[]>([]);

  return {
    handedBack,
    idempotencyKey,
    paymentIds,
    onFolio: (ids: string[], handed: readonly Tender[]) => {
      setPaymentIds((before) => [...before, ...ids]);
      setHandedBack((before) => before + changeOf(handed));
      setIdempotencyKey(crypto.randomUUID());
    },
  };
};

/** The QR code asked for on this screen, and the way back from it. */
const useAskedQr = (after: ReturnType<typeof useAfterSave>) => {
  const [asked, setAsked] = useState<Requested>();
  const queryClient = useQueryClient();
  const request = useMutation(orpc.payment.request.mutationOptions(after));

  return {
    asked,
    request,
    ask: (folioId: string | null, amount: number) => {
      if (folioId) request.mutate({ folioId, amount }, { onSuccess: setAsked });
    },
    /** Reads the folio before leaving the code, so one still payable never stands beside cash. */
    qrBack: async () => {
      await queryClient.invalidateQueries({ queryKey: orpc.folio.get.key() });
      setAsked(undefined);
    },
  };
};

/**
 * A check's payment as the till takes it. Tenders leave the list once they are on the folio,
 * whose balance then says what is left, and the next payment goes with a new key: a retry after
 * a failed QR code is new money, not the old press again.
 */
export const usePayCheck = (check: CheckRecord) => {
  const [tendered, setTendered] = useState<Tender[]>([]);
  const [paidFolio, finish] = useState<string | null>();
  const { handedBack, idempotencyKey, paymentIds, onFolio } = useTaken();
  const after = { ...useAfterSave(), ...useRefreshChangedPrice() };
  const pay = useMutation(orpc.check.pay.mutationOptions(after));
  const bill = useMutation(orpc.check.bill.mutationOptions(after));
  const { asked, request, ask, qrBack } = useAskedQr(after);
  const owed = owedOf(check);
  const left = leftToPay(owed, tendered);
  const change = handedBack + changeOf(tendered);

  /** The tenders are on the folio now: its balance counts them, the list no longer does. */
  const taken = (ids: string[], handed: readonly Tender[]) => {
    onFolio(ids, handed);
    setTendered([]);
  };

  /** Nothing to take: the check closes on its folio as it is, billed first if it isn't yet. */
  const closeFree = () =>
    check.folioId
      ? finish(check.folioId)
      : bill.mutate(
          { id: check.id, expectedDue: 0 },
          { onSuccess: (closed) => finish(closed.folioId) },
        );

  return {
    tendered,
    setTendered,
    owed,
    left,
    change,
    asked,
    paid: paidFolio !== undefined,
    billedFolio: paidFolio ?? check.folioId,
    // A QR payment paid is the last one taken.
    paymentIds: asked ? [...paymentIds, asked.id] : paymentIds,
    busy: pay.isPending || bill.isPending || request.isPending,
    error: pay.error ?? bill.error ?? request.error,
    /** Takes the tenders and `last`, the keypad's, which cover what is left; closes the check. */
    settle: (last: readonly Tender[]) => {
      const handed = [...tendered, ...last];
      const payments = paymentsOf(handed);

      if (owed === 0 && !payments.length) {
        closeFree();

        return;
      }

      pay.mutate(
        { id: check.id, payments, idempotencyKey, expectedDue: owed },
        {
          onSuccess: (closed) => {
            taken(closed.paymentIds, handed);
            finish(closed.folioId);
          },
        },
      );
    },
    /** Takes the tenders first, if any, then asks the folio's QR code for the rest. */
    askQr: () => {
      const rest = left;
      const payments = paymentsOf(tendered);

      if (payments.length) {
        pay.mutate(
          { id: check.id, payments, idempotencyKey, expectedDue: owed },
          {
            onSuccess: (closed) => {
              taken(closed.paymentIds, tendered);
              ask(closed.folioId, rest);
            },
          },
        );
      }
      // Billed already when an earlier ask failed: the folio waits for the rest.
      else if (check.folioId) ask(check.folioId, rest);
      else
        bill.mutate(
          { id: check.id, expectedDue: check.due },
          { onSuccess: (closed) => ask(closed.folioId, rest) },
        );
    },
    qrPaid: () => finish(asked?.folioId ?? null),
    /** An earlier code of the folio's is paid: the check is done if that covered `whole` of it. */
    openPaid: (id: string, whole: boolean) => {
      onFolio([id], []);

      if (whole) finish(check.folioId);
    },
    qrBack,
  };
};
