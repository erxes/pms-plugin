import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { Outputs } from '~/lib/api.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { Tender } from '@/restaurant/components/pos/PayTender.tsx';
import { useRefreshChangedPrice } from './useRestaurant.ts';
import type { CheckRecord } from '@/restaurant/types.ts';
import { changeOf, leftToPay, owedOf } from '@/restaurant/utils/pay.ts';

export type Requested = Outputs['payment']['request'];

/**
 * A check's payment as the till takes it. Tenders leave the list once they are on the folio,
 * whose balance then says what is left, and the next payment goes with a new key: a retry after
 * a failed QR code is new money, not the old press again.
 */
export const usePayCheck = (check: CheckRecord) => {
  const [tendered, setTendered] = useState<Tender[]>([]);
  // The change of tenders already on the folio, still to hand back.
  const [handedBack, setHandedBack] = useState(0);
  const [asked, setAsked] = useState<Requested>();
  const [paidFolio, finish] = useState<string | null>();
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  // The payments taken here: the confirmation shows their eBarimt receipts.
  const [paymentIds, setPaymentIds] = useState<string[]>([]);
  const after = { ...useAfterSave(), ...useRefreshChangedPrice() };
  const pay = useMutation(orpc.check.pay.mutationOptions(after));
  const bill = useMutation(orpc.check.bill.mutationOptions(after));
  const request = useMutation(orpc.payment.request.mutationOptions(after));
  const owed = owedOf(check);
  const left = leftToPay(owed, tendered);
  const change = handedBack + changeOf(tendered);
  const payments = tendered.map(({ method, amount }) => ({ method, amount }));

  /** The tenders are on the folio now: its balance counts them, the list no longer does. */
  const taken = (ids: string[]) => {
    setPaymentIds((before) => [...before, ...ids]);
    setHandedBack(change);
    setTendered([]);
    setIdempotencyKey(crypto.randomUUID());
  };

  const ask = (folioId: string | null, amount: number) => {
    if (folioId) request.mutate({ folioId, amount }, { onSuccess: setAsked });
  };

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
    /** Takes the tenders, which cover what is left, and closes the check. */
    settle: () => {
      if (owed === 0 && !payments.length) {
        if (check.folioId) finish(check.folioId);
        else
          bill.mutate(
            { id: check.id, expectedDue: 0 },
            { onSuccess: (closed) => finish(closed.folioId) },
          );

        return;
      }

      pay.mutate(
        { id: check.id, payments, idempotencyKey, expectedDue: owed },
        {
          onSuccess: (closed) => {
            taken(closed.paymentIds);
            finish(closed.folioId);
          },
        },
      );
    },
    /** Takes the tenders first, if any, then asks the folio's QR code for the rest. */
    askQr: () => {
      const rest = left;

      if (payments.length) {
        pay.mutate(
          { id: check.id, payments, idempotencyKey, expectedDue: owed },
          {
            onSuccess: (closed) => {
              taken(closed.paymentIds);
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
    qrBack: () => setAsked(undefined),
  };
};
