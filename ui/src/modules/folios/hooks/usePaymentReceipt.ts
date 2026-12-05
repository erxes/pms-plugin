import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';
import type { FolioDetail } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { useReceiptPrint } from '@/folios/components/FolioReceipts.tsx';
import type { Payment } from '@/folios/types/folio.ts';
import { type ReceiptState, receiptStatesOf } from '@/folios/utils/receiptValues.ts';

/** How often core's receipts are read while one is on its way. */
const POLL_MS = 2000;

const issuingIds = (states: Map<string, ReceiptState>) =>
  new Set([...states].filter(([, state]) => state.kind === 'issuing').map(([id]) => id));

/**
 * The folio's receipts and each payment's receipt state, read once for all its rows. While a
 * receipt is on its way core's receipts are read every 2 seconds, and no longer once none is.
 * The folio itself is read again only on a change: a payment stops waiting (its receipt arrived,
 * failed or took too long, so its `receiptError` may have changed), or a receipt appears while
 * one waits, whose invoice only the folio's payments name.
 */
export const usePaymentReceipts = (folio: FolioDetail) => {
  const queryClient = useQueryClient();

  const receipts = useQuery({
    ...orpc.receipt.list.queryOptions({ input: { folioId: folio.id } }),
    refetchInterval: ({ state }) =>
      state.status === 'success' &&
      state.data &&
      issuingIds(receiptStatesOf(folio.payments, state.data, state.dataUpdatedAt)).size
        ? POLL_MS
        : false,
  });

  // The time of the last read stands for now, so a payment waits as long as core was asked.
  const states = useMemo(
    () =>
      receipts.data ? receiptStatesOf(folio.payments, receipts.data, receipts.dataUpdatedAt) : null,
    [folio.payments, receipts.data, receipts.dataUpdatedAt],
  );

  const seen = useRef<{ waiting: Set<string>; receipts: Set<string> } | null>(null);

  useEffect(() => {
    if (!states || !receipts.data) return;

    const waiting = issuingIds(states);
    const ids = new Set(receipts.data.map(({ id }) => id));
    const before = seen.current;

    seen.current = { waiting, receipts: ids };

    if (!before) return;

    const settled = [...before.waiting].some((id) => !waiting.has(id));
    const arrived = waiting.size > 0 && [...ids].some((id) => !before.receipts.has(id));

    if (settled || arrived) {
      void queryClient.invalidateQueries({
        queryKey: orpc.folio.get.queryKey({ input: { id: folio.id } }),
      });
    }
  }, [states, receipts.data, folio.id, queryClient]);

  return {
    receipts,
    /** Null until core's receipts are read, or when they could not be. */
    stateOf: (paymentId: string) => states?.get(paymentId) ?? null,
  };
};

/** What a payment row does about its receipt: issue it, try again, or print it. */
export const usePaymentReceipt = (payment: Payment, state: ReceiptState | null) => {
  const issue = useMutation(orpc.receipt.issue.mutationOptions(useAfterChange()));
  const resend = useMutation(orpc.receipt.resend.mutationOptions(useAfterChange()));
  const print = useReceiptPrint();
  const paymentId = payment.id;

  return {
    issue: () => issue.mutate({ paymentId }),
    // Core holds the invoice: core sends its receipt again. Otherwise PMS issues it.
    retry: () =>
      state?.kind === 'retry' && state.resendInvoiceId
        ? resend.mutate({ paymentId })
        : issue.mutate({ paymentId }),
    print: () => {
      if (state?.kind === 'print') print.mutate({ id: state.receiptId });
    },
    pending: issue.isPending || resend.isPending || print.isPending,
  };
};
