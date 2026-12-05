import { IconPrinter, IconReceipt, IconRefresh } from '@tabler/icons-react';
import { Button, cn, Spinner } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import { useLabel } from '~/lib/format.ts';
import { usePaymentReceipt } from '@/folios/hooks/usePaymentReceipt.ts';
import type { Payment } from '@/folios/types/folio.ts';
import { receiptErrorOf } from '@/folios/utils/receiptErrors.ts';
import type { ReceiptState, Resent } from '@/folios/utils/receiptStates.ts';

/**
 * Why a receipt needs another try, in the member's language, with what to do. Core's own words,
 * often English, go in `reason`, shown after it.
 */
const useReceiptErrorText = () => {
  const { t } = useTranslation('pms');

  return (error: string | null): { text: string; reason?: string } => {
    const said = receiptErrorOf(error);

    switch (said.kind) {
      case 'not-answered':
        return {
          text: t('ebarimt-not-answered', 'The tax service has not answered yet. Retry eBarimt.'),
        };
      case 'no-config':
        return { text: t('Set up an eBarimt config for this property') };
      case 'not-given-back':
        return {
          text: t(
            'ebarimt-not-given-back',
            'The eBarimt was not changed after the refund. Retry eBarimt.',
          ),
          reason: said.reason,
        };
      case 'refused':
        return {
          text: t(
            'ebarimt-refused',
            'The tax service refused the receipt. Check the eBarimt config, then retry eBarimt.',
          ),
          reason: said.reason,
        };
    }
  };
};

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
const ReceiptStatus = ({ state }: { state: ReceiptState }) => {
  const { t } = useTranslation('pms');
  const errorText = useReceiptErrorText();
  const error = state.kind === 'retry' ? errorText(state.error) : null;

  return (
    <output
      aria-live="polite"
      className={cn(
        'flex min-w-0 flex-wrap items-center gap-x-1.5 wrap-break-word',
        error || state.kind === 'unavailable' ? 'text-destructive-text' : 'text-muted-foreground',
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
      {error?.text}
      {/* Core's own words, as the tax service gave them, after the member's own sentence. */}
      {error?.reason && (
        <span className="text-muted-foreground">
          {t('ebarimt-reason', 'The tax service said:')} <q>{error.reason}</q>
        </span>
      )}
    </output>
  );
};

/** The row's one button for its receipt, if the member may press it. */
const ReceiptAction = ({
  payment,
  state,
  onResent,
}: {
  payment: Payment;
  state: ReceiptState;
  onResent: (invoiceId: string, sent: Resent) => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const action = usePaymentReceipt(payment, state, onResent);

  if (state.kind === 'print') {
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
  if (state.kind === 'unavailable') {
    return (
      <ReceiptButton
        icon={IconRefresh}
        label={t('Retry')}
        pending={action.reading}
        onClick={action.reload}
      />
    );
  }

  if (!can('pms.payment.manage')) return null;

  if (state.kind === 'issue') {
    return (
      <ReceiptButton
        icon={IconReceipt}
        label={t('Issue eBarimt')}
        pending={action.pending}
        onClick={action.issue}
      />
    );
  }

  if (state.kind !== 'retry') return null;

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
 * A payment row's one eBarimt action: the receipt on its way, Print, Retry with why, or Issue.
 * Printing, and the receipt's state, need only the folio; the rest needs `pms.payment.manage`.
 */
export const PaymentReceiptAction = ({
  payment,
  state,
  payments,
  stateOf,
  onResent,
}: {
  payment: Payment;
  state: ReceiptState;
  /** The folio's payments, among them the one carrying a receipt this one shares. */
  payments: Payment[];
  stateOf: (paymentId: string) => ReceiptState;
  onResent: (invoiceId: string, sent: Resent) => void;
}) => {
  const { can } = useAccess();

  if (state.kind === 'none') return null;

  if (state.kind === 'grouped') {
    // Said only where the lead row shows something the member can act on.
    if (stateOf(state.leadId).kind !== 'print' && !can('pms.payment.manage')) return null;

    return <SharedReceipt lead={payments.find(({ id }) => id === state.leadId)} />;
  }

  return (
    <>
      <ReceiptStatus state={state} />
      <ReceiptAction payment={payment} state={state} onResent={onResent} />
    </>
  );
};
