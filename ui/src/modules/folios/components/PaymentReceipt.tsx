import { NOT_GIVEN_BACK, NO_EBARIMT_CONFIG } from '@pms/api/receipt-errors';
import { IconPrinter, IconReceipt, IconRefresh } from '@tabler/icons-react';
import { Button, Spinner } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import { useLabel } from '~/lib/format.ts';
import { usePaymentReceipt } from '@/folios/hooks/usePaymentReceipt.ts';
import type { Payment } from '@/folios/types/folio.ts';
import type { ReceiptState } from '@/folios/utils/receiptValues.ts';

/** Why a receipt needs another try, in the member's language, with what to do. */
const useReceiptErrorText = () => {
  const { t } = useTranslation('pms');

  return (error: string | null) => {
    if (error === null) {
      return t('ebarimt-not-answered', 'The tax service has not answered yet. Retry eBarimt.');
    }

    if (error === NO_EBARIMT_CONFIG) return t('Set up an eBarimt config for this property');

    if (error.startsWith(NOT_GIVEN_BACK)) {
      // A refusal appends core's own text in brackets.
      const reason = error
        .slice(NOT_GIVEN_BACK.length)
        .trim()
        .replace(/^\((.*)\)$/su, '$1');

      return reason
        ? t('ebarimt-not-given-back-reason', {
            defaultValue:
              'The eBarimt was not changed after the refund: {{reason}}. Fix that, then retry eBarimt.',
            reason,
          })
        : t(
            'ebarimt-not-given-back',
            'The eBarimt was not changed after the refund. Retry eBarimt.',
          );
    }

    return t('ebarimt-refused', {
      defaultValue:
        'The tax service refused the receipt: {{reason}}. Fix that, then retry eBarimt.',
      reason: error,
    });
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

/**
 * A payment row's one eBarimt action: the receipt on its way, Print, Retry with why, or Issue.
 * Printing, and where a shared receipt is, need only the folio; the rest needs
 * `pms.payment.manage`.
 */
export const PaymentReceiptAction = ({
  payment,
  state,
  payments,
}: {
  payment: Payment;
  state: ReceiptState | null;
  /** The folio's payments, among them the one carrying a receipt this one shares. */
  payments: Payment[];
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const errorText = useReceiptErrorText();
  const action = usePaymentReceipt(payment, state);

  if (!state || state.kind === 'none') return null;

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

  if (state.kind === 'grouped') {
    return <SharedReceipt lead={payments.find(({ id }) => id === state.leadId)} />;
  }

  if (!can('pms.payment.manage')) return null;

  if (state.kind === 'issuing') {
    return (
      <output aria-live="polite" className="flex items-center gap-1.5 text-muted-foreground">
        <Spinner size="sm" />
        {t('Issuing…')}
      </output>
    );
  }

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

  return (
    <>
      <span className="min-w-0 text-destructive-text wrap-break-word">
        {errorText(state.error)}
      </span>
      <ReceiptButton
        icon={IconRefresh}
        label={t('Retry eBarimt')}
        pending={action.pending}
        onClick={action.retry}
      />
    </>
  );
};
