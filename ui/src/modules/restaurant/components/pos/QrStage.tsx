import { IconQrcodeOff } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Dialog, Spinner, useConfirm } from 'erxes-ui';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useLabel } from '~/lib/format.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { TestPayment } from '@/folios/components/PaymentDone.tsx';
import { useAwaitPayment } from '@/folios/hooks/useAwaitPayment.ts';
import { imageOf, isWaiting } from '@/folios/utils/paymentValues.ts';
import { Due } from './PayDue.tsx';

/**
 * The way out when the gateway can't be reached to cancel the code: the cashier takes the money
 * another way after reading that the guest must not pay the code too.
 */
const LeaveOpen = ({ onLeave }: { onLeave: () => void }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();

  const leave = async () => {
    try {
      await confirm({
        message: t(
          'pay-leave-qr',
          'The QR code could not be cancelled, so the guest can still pay it. Take the payment another way only if they have not paid it and will not. Money paid twice shows as credit on the folio.',
        ),
        options: confirmLabels,
      });
    } catch {
      return;
    }

    onLeave();
  };

  return (
    <Button variant="outline" onClick={() => void leave()}>
      {t('pay-another-way', 'Take the payment another way')}
    </Button>
  );
};

/**
 * A QR payment the guest can still pay: the wait for it, and the ways out. A failed check leaves
 * the code payable, so it is asked about again or cancelled before money is taken another way.
 */
const OpenPayment = ({
  paymentId,
  waiting,
  error,
  onRetry,
  onPaid,
  onBack,
  onLeave,
}: {
  paymentId: string;
  waiting: boolean;
  error: Error | null;
  onRetry: () => void;
  onPaid: () => void;
  onBack: () => void;
  onLeave: () => void;
}) => {
  const { t } = useTranslation('pms');

  const cancel = useMutation(
    orpc.payment.cancel.mutationOptions(
      useAfterSave(({ status: left }: { status: string }) =>
        left === 'paid' ? onPaid() : onBack(),
      ),
    ),
  );

  return (
    <>
      {waiting && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" />
          {t('Waiting for the payment…')}
        </div>
      )}
      <ErrorText error={cancel.error ?? error} />
      <div className="flex flex-wrap justify-center gap-2">
        {!waiting && <Button onClick={onRetry}>{t('Retry')}</Button>}
        <Button
          variant="outline"
          disabled={cancel.isPending}
          onClick={() => cancel.mutate({ paymentId })}
        >
          {t('Cancel')}
        </Button>
        {cancel.isError && <LeaveOpen onLeave={onLeave} />}
      </div>
    </>
  );
};

/** Why there is no code to scan: core sent none, or it was on a screen since closed. */
const NoCode = ({ earlier }: { earlier: boolean }) => {
  const { t } = useTranslation('pms');

  return earlier ? (
    <Blank
      icon={IconQrcodeOff}
      title={t('pay-open-qr', 'A QR code is still open')}
      hint={t(
        'pay-open-qr-hint',
        'The guest can still pay the code shown earlier. Wait for it, or cancel it to take the payment another way.',
      )}
    />
  ) : (
    <Blank
      icon={IconQrcodeOff}
      title={t('pay-no-qr', 'No QR code to scan')}
      hint={t(
        'pay-no-qr-hint',
        'The payment gateway sent no QR code. Go back and pay another way.',
      )}
    />
  );
};

interface Asked {
  id: string;
  amount: number;
  invoiceId: string | null;
  qrImage?: string | null;
}

/**
 * The QR code for what is left, until the guest's bank pays it. Asking stops once the payment is
 * final: an expired or failed one goes back to choosing how to pay. It also stops when it can't be
 * asked about: the cashier retries or cancels it. Core's
 * test gateway sends no QR code: the cashier pays its invoice here instead. A guest who changes
 * their mind has the payment cancelled; one the bank took meanwhile still counts as paid.
 */
export const QrStage = ({
  asked,
  test = false,
  earlier = false,
  currency,
  onPaid,
  onBack,
  onLeave,
}: {
  asked: Asked;
  /** Made at core's test gateway. */
  test?: boolean;
  /** Asked for on a screen since closed, whose code can't be shown again. */
  earlier?: boolean;
  currency: string;
  onPaid: () => void;
  onBack: () => void;
  /** Leaves the code as it is, once it could not be cancelled. */
  onLeave: () => void;
}) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const { status, waiting, error, ask } = useAwaitPayment(asked.id, onPaid);

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <Due
        label={earlier ? t('To pay') : t('Scan to pay')}
        amount={asked.amount}
        currency={currency}
      />
      {asked.qrImage && (
        <img
          src={imageOf(asked.qrImage)}
          alt={t('Payment QR code')}
          className="aspect-square w-full max-w-80 rounded-md bg-white p-2"
        />
      )}
      {!asked.qrImage && !test && <NoCode earlier={earlier} />}
      {waiting && test && asked.invoiceId && (
        <TestPayment invoiceId={asked.invoiceId} onPaid={ask} />
      )}
      {isWaiting(status) ? (
        <OpenPayment
          paymentId={asked.id}
          waiting={waiting}
          error={error}
          onRetry={ask}
          onPaid={onPaid}
          onBack={onBack}
          onLeave={onLeave}
        />
      ) : (
        <>
          {status && status !== 'paid' && (
            <p className="text-sm text-destructive">
              {t('qr-not-paid', 'The QR payment is {{status}}: ask again or pay another way', {
                status: label(status).toLowerCase(),
              })}
            </p>
          )}
          {status !== 'paid' && (
            <Button variant="outline" onClick={onBack}>
              {t('Back')}
            </Button>
          )}
        </>
      )}
    </div>
  );
};

/**
 * A code just asked for, large and in the middle of the screen for the guest to scan. A press
 * outside or Escape leaves it open: only the payment or its buttons end it.
 */
export const QrDialog = ({
  title,
  ...stage
}: Omit<ComponentProps<typeof QrStage>, 'earlier'> & { title: string }) => (
  <Dialog open>
    <Dialog.Content className="max-h-dvh overflow-y-auto sm:max-w-md">
      <Dialog.Header>
        <Dialog.Title>{title}</Dialog.Title>
      </Dialog.Header>
      <QrStage {...stage} />
    </Dialog.Content>
  </Dialog>
);
