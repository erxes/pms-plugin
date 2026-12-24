import { Spinner } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import type { FolioDetail } from '~/lib/api.ts';
import { useFolio } from '@/folios/hooks/useFolio.ts';
import { usePaymentReceipts } from '@/folios/hooks/usePaymentReceipt.ts';
import { receiptLeadsOf } from '@/folios/utils/receiptStates.ts';
import { PaymentReceiptAction } from './PaymentReceipt.tsx';

/** The receipts of payments the folio already lists: one action each, as on the payment rows. */
const Receipts = ({
  folio,
  paymentIds,
  mayIssue,
}: {
  folio: FolioDetail;
  paymentIds: string[];
  mayIssue: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { states, stateOf, resend } = usePaymentReceipts(folio, paymentIds);

  const leads = receiptLeadsOf(paymentIds, states).flatMap((id) =>
    folio.payments.filter((payment) => payment.id === id),
  );

  if (!leads.length) return null;

  return (
    <section
      aria-label={t('eBarimt receipts')}
      className="w-full space-y-2 rounded-md border p-3 text-start text-sm"
    >
      <p className="font-semibold">{t('eBarimt receipts')}</p>
      {leads.map((lead) => (
        <div key={lead.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <PaymentReceiptAction
            payment={lead}
            state={stateOf(lead.id)}
            payments={folio.payments}
            stateOf={stateOf}
            onResent={resend}
            mayIssue={mayIssue}
          />
        </div>
      ))}
    </section>
  );
};

/**
 * The eBarimt of the payments one confirmation took, on the confirmation itself: one action per
 * receipt (a split taken at once has one), Issuing… until it is issued, then Print.
 */
export const ConfirmedReceipts = ({
  folioId,
  paymentIds,
  mayIssue,
}: {
  folioId: string;
  paymentIds: string[];
  /** The member may issue these and send them again: at the till, whoever takes its payments. */
  mayIssue: boolean;
}) => {
  const { t } = useTranslation('pms');
  const folio = useFolio(folioId);
  const listed = folio.data?.payments ?? [];

  // Listed as taken: a gateway payment the folio still lists as pending is read again first.
  const known = paymentIds.every((id) =>
    listed.some((payment) => payment.id === id && payment.status !== 'pending'),
  );

  if (folio.data && known)
    return <Receipts folio={folio.data} paymentIds={paymentIds} mayIssue={mayIssue} />;

  // The payment above stays as taken: only its receipt could not be shown.
  if (folio.error) {
    return (
      <ErrorText
        error={folio.error}
        lead={t('ebarimt-receipts-failed', 'The eBarimt receipts could not be read.')}
        onRetry={() => void folio.refetch()}
        retrying={folio.isFetching}
      />
    );
  }

  // The folio is read again after the payment: wait for it to list the payment.
  return folio.isFetching || folio.isPending ? (
    <output aria-live="polite" className="flex items-center gap-1.5 text-muted-foreground">
      <Spinner size="sm" />
      <span className="sr-only">{t('Loading…')}</span>
    </output>
  ) : null;
};
