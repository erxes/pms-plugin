import { IconCircleCheck, IconPrinter, IconQrcodeOff } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Dialog, Spinner, useMoney } from 'erxes-ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useLabel } from '~/lib/format.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { usePaymentMethods } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { useReceiptPrint } from '@/folios/components/FolioReceipts.tsx';
import { inForce } from '@/folios/utils/receiptValues.ts';
import { imageOf } from '@/folios/utils/paymentValues.ts';
import { usePayCheck, type Requested } from '@/restaurant/hooks/usePayCheck.ts';
import { usePrintCheck } from '@/restaurant/hooks/usePrintCheck.ts';
import { isWaiting } from '@/restaurant/utils/pay.ts';
import type { CheckRecord } from '@/restaurant/types.ts';
import { type Method, MethodPicker, type Tender, TenderEntry, TenderList } from './PayTender.tsx';

const POLL_MS = 3000;

const Due = ({ label, amount, currency }: { label: string; amount: number; currency: string }) => {
  const money = useMoney();

  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-lg font-semibold tabular-nums">{money(amount, currency)}</span>
    </div>
  );
};

/**
 * The QR code for what is left, until the guest's bank pays it. Asking stops once the payment is
 * final or can't be asked about: an expired or failed one goes back to choosing how to pay.
 */
const QrStage = ({
  asked,
  currency,
  onPaid,
  onBack,
}: {
  asked: Requested;
  currency: string;
  onPaid: () => void;
  onBack: () => void;
}) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  // Paid refetches the check, as the other payments do; still waiting refetches nothing.
  const { onSuccess: settled } = useAfterSave(onPaid);

  const {
    mutate: refresh,
    data: checked,
    error,
  } = useMutation(orpc.payment.refresh.mutationOptions());

  const status = checked?.status;
  const waiting = isWaiting(status) && !error;

  useEffect(() => {
    if (!waiting) return undefined;

    const timer = setInterval(
      () =>
        refresh(
          { paymentId: asked.id },
          { onSuccess: (payment) => payment.status === 'paid' && settled(payment) },
        ),
      POLL_MS,
    );

    return () => clearInterval(timer);
  }, [waiting, refresh, settled, asked.id]);

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <Due label={t('Scan to pay')} amount={asked.amount} currency={currency} />
      {asked.qrImage ? (
        <img src={imageOf(asked.qrImage)} alt={t('Payment QR code')} className="size-48" />
      ) : (
        <Blank
          icon={IconQrcodeOff}
          title={t('pay-no-qr', 'No QR code to scan')}
          hint={t(
            'pay-no-qr-hint',
            'The payment gateway sent no QR code. Go back and pay another way.',
          )}
        />
      )}
      {waiting ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" />
          {t('Waiting for the payment…')}
        </p>
      ) : (
        <>
          {status && status !== 'paid' && (
            <p className="text-sm text-destructive">
              {t('qr-not-paid', 'The QR payment is {{status}}: ask again or pay another way', {
                status: label(status).toLowerCase(),
              })}
            </p>
          )}
          <ErrorText error={error} />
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

/** Paid: the change to hand back, and the receipt or the bill to print. */
const DoneStage = ({
  check,
  change,
  onDone,
}: {
  check: CheckRecord;
  change: number;
  onDone: () => void;
}) => {
  const { t } = useTranslation('pms');
  const printCheck = usePrintCheck();
  const printReceipt = useReceiptPrint();
  const folioId = check.folioId ?? '';

  const receipts = useQuery(
    orpc.receipt.list.queryOptions({ input: { folioId }, enabled: Boolean(folioId) }),
  );

  const receipt = receipts.data?.find(inForce);

  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <IconCircleCheck className="size-10 text-success-text" aria-hidden />
      <p className="font-semibold">{t('Paid')}</p>
      {change > 0 && (
        <Due label={t('Change to give back')} amount={change} currency={check.currency} />
      )}
      <div className="flex w-full flex-wrap justify-center gap-2">
        {receipt && (
          <Button
            variant="outline"
            disabled={printReceipt.isPending}
            onClick={() => printReceipt.mutate({ id: receipt.id })}
          >
            <IconPrinter />
            {t('Print the receipt')}
          </Button>
        )}
        <Button variant="outline" onClick={() => printCheck.bill(check)}>
          <IconPrinter />
          {t('Print the bill')}
        </Button>
        <Button onClick={onDone}>{t('Done')}</Button>
      </div>
    </div>
  );
};

/** The tenders so far and, while some is left, the way and the amount of the next one. */
const Tenders = ({
  tendered,
  onChange,
  methods,
  method,
  onChoose,
  left,
  currency,
}: {
  tendered: Tender[];
  onChange: (next: (now: Tender[]) => Tender[]) => void;
  methods: Method[];
  method: Method;
  onChoose: (method: Method) => void;
  left: number;
  currency: string;
}) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <TenderList
        tendered={tendered}
        currency={currency}
        onRemove={(id) => onChange((now) => now.filter((tender) => tender.id !== id))}
      />
      {left > 0 && (
        <>
          {tendered.length > 0 && (
            <Due label={t('Left to pay')} amount={left} currency={currency} />
          )}
          <MethodPicker methods={methods} chosen={method} onChoose={onChoose} />
          {method !== 'invoice' && (
            <TenderEntry
              key={`${method}-${left}`}
              method={method}
              left={left}
              currency={currency}
              onAdd={(tender) => onChange((now) => [...now, tender])}
            />
          )}
        </>
      )}
    </>
  );
};

/**
 * Takes the table's payment: cash, a card or more than one way, then what is left by QR code if
 * it is on. The check closes on its own folio, which closes once paid.
 */
const Payer = ({ check, onDone }: { check: CheckRecord; onDone: () => void }) => {
  const { t } = useTranslation('pms');
  const { recorded, online } = usePaymentMethods();
  const methods: Method[] = [...recorded, ...(online ? ['invoice' as const] : [])];
  const [method, setMethod] = useState<Method>(methods[0] ?? 'cash');

  const { tendered, setTendered, owed, left, change, asked, paid, busy, error, ...act } =
    usePayCheck(check);

  if (paid) return <DoneStage check={check} change={change} onDone={onDone} />;

  if (asked) {
    return (
      <QrStage asked={asked} currency={check.currency} onPaid={act.qrPaid} onBack={act.qrBack} />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Due label={t('To pay')} amount={owed} currency={check.currency} />
      <Tenders
        tendered={tendered}
        onChange={setTendered}
        methods={methods}
        method={method}
        onChoose={setMethod}
        left={left}
        currency={check.currency}
      />
      {change > 0 && (
        <Due label={t('Change to give back')} amount={change} currency={check.currency} />
      )}
      <ErrorText error={error} />
      {left === 0 && (
        <Button disabled={busy} onClick={act.settle}>
          {t('Take the payment')}
        </Button>
      )}
      {left > 0 && method === 'invoice' && (
        <Button disabled={busy} onClick={act.askQr}>
          {t('Show the QR code')}
        </Button>
      )}
    </div>
  );
};

export const PayDialog = ({
  check,
  open,
  onClose,
  onDone,
}: {
  check: CheckRecord;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Content className="max-h-dvh overflow-y-auto sm:max-w-md">
        <Dialog.Header>
          <Dialog.Title>
            {t('Pay {{check}}', {
              check: check.tableName
                ? t('Table {{table}}', { table: check.tableName })
                : check.number,
            })}
          </Dialog.Title>
        </Dialog.Header>
        {open && <Payer key={check.id} check={check} onDone={onDone} />}
      </Dialog.Content>
    </Dialog>
  );
};
