import { IconPrinter, IconReceipt, IconRefresh } from '@tabler/icons-react';
import { Button, cn, Spinner } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useLabel } from '~/lib/format.ts';
import { ReceiptErrorText } from '@/folios/components/ReceiptError.tsx';
import { usePaymentReceipt } from '@/folios/hooks/usePaymentReceipt.ts';
import type { Payment } from '@/folios/types/folio.ts';
import { receiptButtonOf, type ReceiptState, type Resent } from '@/folios/utils/receiptStates.ts';

/** One of the row's receipt buttons, held while its request is on its way. */
const ReceiptButton = ({
  icon: Icon,
  label,
  pending,
  onClick,
}: {
  icon: typeof IconPrinter;
  label: string;
  pending: boolean;
  onClick: () => void;
}) => (
  <Button type="button" variant="outline" size="sm" disabled={pending} onClick={onClick}>
    <Icon />
    {label}
  </Button>
);

/** Says the payment shares the receipt that the `lead` payment's row carries. */
const SharedReceipt = ({ lead }: { lead: Payment | undefined }) => {
  const { t } = useTranslation('pms');
  const label = useLabel();

  if (!lead) return null;

  return (
    <span className="text-muted-foreground">
      {t('ebarimt-with-payment', {
        defaultValue: 'On one eBarimt with the {{method}} payment',
        method: label(lead.method),
      })}
    </span>
  );
};

/** What the row says of its receipt, in a region that stays mounted so a change is announced. */
const ReceiptStatus = ({ state, mayIssue }: { state: ReceiptState; mayIssue: boolean }) => {
  const { t } = useTranslation('pms');

  return (
    <output
      aria-live="polite"
      className={cn(
        'flex min-w-0 flex-wrap items-center gap-x-1.5 wrap-break-word',
        state.kind === 'retry' || state.kind === 'unavailable'
          ? 'text-destructive-text'
          : state.kind === 'unconfirmed'
            ? 'text-warning-text'
            : 'text-muted-foreground',
      )}
    >
      {(state.kind === 'issuing' || state.kind === 'loading') && <Spinner size="sm" />}
      {state.kind === 'issuing' && t('Issuing…')}
      {state.kind === 'loading' && <span className="sr-only">{t('Loading…')}</span>}
      {state.kind === 'unavailable' &&
        t(
          'ebarimt-unavailable',
          'The eBarimt status could not be read. The payment is recorded: read it again.',
        )}
      {state.kind === 'print' && <span className="sr-only">{t('eBarimt issued')}</span>}
      {state.kind === 'retry' && <ReceiptErrorText error={state.error} mayIssue={mayIssue} />}
      {state.kind === 'unconfirmed' && (
        <ReceiptErrorText error={state.error} mayIssue={mayIssue} unconfirmed />
      )}
    </output>
  );
};

/** The row's one button for its receipt, if the member may press it. */
const ReceiptAction = ({
  payment,
  state,
  mayIssue,
  onResent,
}: {
  payment: Payment;
  state: ReceiptState;
  mayIssue: boolean;
  onResent: (invoiceId: string, sent: Resent) => void;
}) => {
  const { t } = useTranslation('pms');
  const action = usePaymentReceipt(payment, state, onResent);
  const button = receiptButtonOf(state, mayIssue);

  if (button === 'print') {
    return (
      <ReceiptButton
        icon={IconPrinter}
        label={t('pos-print-ebarimt', 'Print eBarimt')}
        pending={action.pending}
        onClick={action.print}
      />
    );
  }

  // Reading again needs only the folio, as reading did; nothing is issued.
  if (button === 'read') {
    return (
      <ReceiptButton
        icon={IconRefresh}
        label={t('Read eBarimt again')}
        pending={action.reading}
        onClick={action.reload}
      />
    );
  }

  if (button === 'issue') {
    return (
      <ReceiptButton
        icon={IconReceipt}
        label={t('Issue eBarimt')}
        pending={action.pending}
        onClick={action.issue}
      />
    );
  }

  if (button !== 'retry') return null;

  return (
    <ReceiptButton
      icon={IconRefresh}
      label={t('Retry eBarimt')}
      pending={action.pending}
      onClick={action.retry}
    />
  );
};

/**
 * A payment row's one eBarimt action: the receipt on its way, Print, Retry with why, or Issue;
 * none, with what to check, for a receipt the tax service did not confirm.
 * Printing, and the receipt's state, need only the folio; the rest needs `mayIssue`.
 */
export const PaymentReceiptAction = ({
  payment,
  state,
  payments,
  stateOf,
  onResent,
  mayIssue,
}: {
  payment: Payment;
  state: ReceiptState;
  /** The folio's payments, among them the one carrying a receipt this one shares. */
  payments: Payment[];
  stateOf: (paymentId: string) => ReceiptState;
  onResent: (invoiceId: string, sent: Resent) => void;
  /** The member may issue the receipt and send it again. */
  mayIssue: boolean;
}) => {
  if (state.kind === 'none') return null;

  if (state.kind === 'grouped') {
    // Said only where the lead row shows something the member can act on.
    if (stateOf(state.leadId).kind !== 'print' && !mayIssue) return null;

    return <SharedReceipt lead={payments.find(({ id }) => id === state.leadId)} />;
  }

  return (
    <>
      <ReceiptStatus state={state} mayIssue={mayIssue} />
      <ReceiptAction payment={payment} state={state} mayIssue={mayIssue} onResent={onResent} />
    </>
  );
};
