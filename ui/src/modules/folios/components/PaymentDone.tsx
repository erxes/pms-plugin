import { orpc as core } from '@erxes/core-contract/client';
import { IconCircleCheck } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Spinner } from 'erxes-ui';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useLabel } from '~/lib/format.ts';
import { useAwaitPayment } from '@/folios/hooks/useAwaitPayment.ts';
import type { Payment } from '@/folios/types/folio.ts';
import type { Requested } from '@/folios/types/paymentForm.ts';
import { ConfirmedReceipts } from './ConfirmedReceipts.tsx';

/**
 * A payment just recorded: what was taken, its eBarimt (Issuing…, then Print in one press) and
 * Done, which only closes this. Nothing here changes the payment.
 */
export const PaymentRecorded = ({
  payment,
  currency,
  done,
}: {
  payment: Pick<
    Payment,
    'id' | 'folioId' | 'amount' | 'method' | 'currency' | 'foreignAmount' | 'changeGiven'
  >;
  currency: string;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const { can } = useAccess();
  const title = useRef<HTMLOutputElement>(null);

  // The form's button is gone: focus moves to what took its place, which is also announced.
  useEffect(() => title.current?.focus(), []);

  return (
    <div className="flex flex-col items-start gap-3 p-3 text-sm">
      <output
        ref={title}
        tabIndex={-1}
        className="flex items-center gap-2 font-semibold outline-none"
      >
        <IconCircleCheck className="size-5 text-success-text" aria-hidden />
        {t('Payment recorded')}
      </output>
      <p>
        <Money amount={payment.amount} currency={currency} />
        {` · ${label(payment.method)}`}
        {payment.currency && payment.foreignAmount !== null && (
          <>
            {' · '}
            <Money amount={payment.foreignAmount} currency={payment.currency} />
          </>
        )}
      </p>
      {payment.changeGiven > 0 && (
        <p className="font-medium">
          {`${t('Change given')} `}
          <Money amount={payment.changeGiven} currency={currency} />
        </p>
      )}
      <ConfirmedReceipts
        folioId={payment.folioId}
        paymentIds={[payment.id]}
        mayIssue={can('pms.payment.manage')}
      />
      <Button size="sm" onClick={done}>
        {t('Done')}
      </Button>
    </div>
  );
};

/** Core's test gateway charges nothing: the desk pays its invoice here, as a guest's bank would. */
export const TestPayment = ({ invoiceId, onPaid }: { invoiceId: string; onPaid: () => void }) => {
  const { t } = useTranslation('pms');
  const pay = useMutation(core.payments.payTestInvoice.mutationOptions({ onSuccess: onPaid }));

  return (
    <>
      <p className="text-muted-foreground">
        {t(
          'test-gateway-hint',
          'This is the test gateway: nothing is charged. Pay it here to go on.',
        )}
      </p>
      <Button
        size="sm"
        variant="secondary"
        disabled={pay.isPending}
        onClick={() => pay.mutate({ id: invoiceId })}
      >
        {t('Pay as a test')}
      </Button>
      <ErrorText error={pay.error} />
    </>
  );
};

/**
 * A gateway payment requested from the folio, waited for while the guest pays: once paid, its
 * eBarimt shows as on the payment row (core issues it), with Print in one press. At core's test
 * gateway the desk pays it itself.
 */
export const RequestedReceipt = ({
  requested,
  test = false,
}: {
  requested: Requested;
  /** Made at core's test gateway. */
  test?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { status, waiting, error, ask } = useAwaitPayment(requested.id);

  if (status === 'paid') {
    return (
      <>
        <output className="flex items-center gap-2 font-semibold">
          <IconCircleCheck className="size-5 text-success-text" aria-hidden />
          {t('Paid')}
        </output>
        <ConfirmedReceipts
          folioId={requested.folioId}
          paymentIds={[requested.id]}
          mayIssue={can('pms.payment.manage')}
        />
      </>
    );
  }

  return (
    <>
      <p>{t('The payment request was made. It is pending under Payments.')}</p>
      {waiting && (
        <output className="flex items-center gap-2 text-muted-foreground">
          <Spinner className="size-4" />
          {t('Waiting for the payment…')}
        </output>
      )}
      {waiting && test && requested.invoiceId && (
        <TestPayment invoiceId={requested.invoiceId} onPaid={ask} />
      )}
      <ErrorText error={error} />
    </>
  );
};
