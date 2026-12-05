import {
  type QueryKey,
  useIsFetching,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FolioDetail, Outputs } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { useReceiptPrint } from '@/folios/components/FolioReceipts.tsx';
import type { Payment } from '@/folios/types/folio.ts';
import type { Receipt } from '@/folios/types/receipt.ts';
import {
  answeredSince,
  anyIssuing,
  invoicesOnRows,
  type ReceiptState,
  type ReceiptFacts,
  receiptChangeKey,
  receiptStatesOf,
  type Resent,
  withLive,
} from '@/folios/utils/receiptStates.ts';

/** How often a receipt on its way is read again. */
const POLL_MS = 2000;

/** Reads the folio again when its receipts moved on since the last look. */
const useFolioOnChange = (folioId: string, key: string, read: boolean) => {
  const queryClient = useQueryClient();
  const seen = useRef<string | null>(null);

  useEffect(() => {
    if (!read) return;

    const before = seen.current;

    seen.current = key;

    if (before !== null && before !== key) {
      void queryClient.invalidateQueries({
        queryKey: orpc.folio.get.queryKey({ input: { id: folioId } }),
      });
    }
  }, [folioId, key, read, queryClient]);
};

type Live = Outputs['receipt']['states'];

/** The payments' receipt states from what was read of them and of core's receipts. */
const statesFrom = (
  payments: Payment[],
  list: { data?: Receipt[]; failed: boolean },
  live: Live | undefined,
  { resent, awaited }: Pick<ReceiptFacts, 'resent' | 'awaited'>,
) =>
  receiptStatesOf(withLive(payments, live?.payments), {
    receipts: list.data,
    failed: list.failed,
    now: live?.now.getTime() ?? null,
    resent,
    awaited,
  });

/**
 * The gateway payments a confirmation screen just took, awaited from the server's time at its
 * first answer after the screen opened (a cached one may be minutes old), unless core issues
 * no receipt for the folio.
 */
const useAwaited = (folioId: string, paymentIds: readonly string[], liveKey: QueryKey) => {
  const queryClient = useQueryClient();
  const [openedAt] = useState(() => Date.now());
  const [since, setSince] = useState<number | null>(null);
  const fresh = answeredSince(queryClient.getQueryState<Live>(liveKey), openedAt);
  const now = fresh?.now.getTime() ?? null;

  // Kept from the first fresh answer: set while rendering, React renders again before painting.
  if (since === null && now !== null) setSince(now);

  const key = paymentIds.join(',');

  const issuer = useQuery({
    ...orpc.receipt.issuer.queryOptions({ input: { folioId } }),
    enabled: key !== '',
  });

  // Not read: awaited as before, so a receipt that does come is not missed.
  const issues = issuer.data?.issues ?? (issuer.isError ? true : undefined);

  return useMemo(
    () => (key ? { paymentIds: new Set(key.split(',')), since, issues } : undefined),
    [key, since, issues],
  );
};

/**
 * Each payment's receipt state, read once for all the folio's rows. While a receipt is on its way
 * the payments' receipt fields (`receipt.states`, which also gives the server's time) and core's
 * receipts are read every 2 seconds, and no longer once none is. The folio itself is read again
 * only when either changed.
 */
export const usePaymentReceipts = (
  folio: FolioDetail,
  /** Payments a confirmation screen just took: their gateway receipts are on their way. */
  confirmed: readonly string[] = [],
) => {
  const queryClient = useQueryClient();
  const [resent, setResent] = useState<ReadonlyMap<string, Resent>>(new Map());
  const listOptions = orpc.receipt.list.queryOptions({ input: { folioId: folio.id } });
  const liveOptions = orpc.receipt.states.queryOptions({ input: { folioId: folio.id } });

  const awaited = useAwaited(folio.id, confirmed, liveOptions.queryKey);

  // Asked after each read, from both reads as cached, so polling stops once nothing is on its way.
  const refetchInterval = () => {
    const list = queryClient.getQueryState(listOptions.queryKey);
    const read = queryClient.getQueryState(liveOptions.queryKey);

    const states = statesFrom(
      folio.payments,
      { data: list?.data, failed: list?.status === 'error' || read?.status === 'error' },
      read?.data,
      { resent, awaited },
    );

    return anyIssuing(states) ? POLL_MS : false;
  };

  const receipts = useQuery({ ...listOptions, refetchInterval });
  const live = useQuery({ ...liveOptions, refetchInterval });

  // Either read failing leaves a receipt on its way unknown: the row says so, with a way to read
  // again, rather than waiting on.
  const failed = receipts.isError || live.isError;

  const states = useMemo(
    () =>
      statesFrom(folio.payments, { data: receipts.data, failed }, live.data, { resent, awaited }),
    [folio.payments, receipts.data, failed, live.data, resent, awaited],
  );

  useFolioOnChange(
    folio.id,
    receiptChangeKey(live.data?.payments, receipts.data),
    live.isSuccess && receipts.isSuccess,
  );

  return {
    receipts,
    states,
    stateOf: (paymentId: string) => states.get(paymentId) ?? ({ kind: 'none' } as const),
    /** The invoices whose receipts the rows stand for. */
    onRows: invoicesOnRows(withLive(folio.payments, live.data?.payments), states),
    /** Core sends the invoice's receipt again from `at`, server time, in place of `receiptId`. */
    resend: (invoiceId: string, sent: Resent) =>
      setResent((before) => new Map(before).set(invoiceId, sent)),
  };
};

/** What a payment row does about its receipt: issue it, try again, or print it. */
export const usePaymentReceipt = (
  payment: Payment,
  state: ReceiptState,
  onResent: (invoiceId: string, sent: Resent) => void,
) => {
  const issue = useMutation(orpc.receipt.issue.mutationOptions(useAfterChange()));
  const invoiceId = payment.receiptInvoiceId ?? payment.invoiceId;
  const failedReceiptId = state.kind === 'retry' ? state.failedReceiptId : null;

  const resend = useMutation(
    orpc.receipt.resend.mutationOptions(
      useAfterChange(({ requestedAt }: { requestedAt: Date }) => {
        if (invoiceId)
          onResent(invoiceId, { receiptId: failedReceiptId, at: requestedAt.getTime() });
      }),
    ),
  );

  const print = useReceiptPrint();
  const paymentId = payment.id;
  const queryClient = useQueryClient();
  const reading = useIsFetching({ queryKey: orpc.receipt.key() }) > 0;

  return {
    /** Reads the receipts again after a failed read; nothing is issued. */
    reload: () => void queryClient.invalidateQueries({ queryKey: orpc.receipt.key() }),
    reading,
    issue: () => issue.mutate({ paymentId }),
    // Core holds the receipt, or the invoice is core's own: core sends it again. Otherwise PMS
    // issues it.
    retry: () =>
      failedReceiptId !== null || payment.method === 'invoice'
        ? resend.mutate({ paymentId })
        : issue.mutate({ paymentId }),
    print: () => {
      if (state.kind === 'print') print.mutate({ id: state.receiptId });
    },
    pending: issue.isPending || resend.isPending || print.isPending,
  };
};
