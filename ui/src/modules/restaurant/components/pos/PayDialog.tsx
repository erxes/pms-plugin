import { IconCircleCheck, IconPrinter } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Dialog, Spinner, useMoney } from 'erxes-ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { usePaymentMethods } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { useReceiptPrint } from '@/folios/components/FolioReceipts.tsx';
import { inForce } from '@/folios/utils/receiptValues.ts';
import { imageOf } from '@/folios/utils/paymentValues.ts';
import { usePrintCheck } from '@/restaurant/hooks/usePrintCheck.ts';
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

type Requested = Outputs['payment']['request'];

/** The QR code for what is left, until the guest's bank pays it. */
const QrStage = ({
  asked,
  currency,
  onPaid,
}: {
  asked: Requested;
  currency: string;
  onPaid: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { mutate: check, data: checked } = useMutation(orpc.payment.refresh.mutationOptions());

  useEffect(() => {
    const timer = setInterval(() => check({ paymentId: asked.id }), POLL_MS);

    return () => clearInterval(timer);
  }, [asked.id, check]);

  useEffect(() => {
    if (checked?.status === 'paid') onPaid();
  }, [checked, onPaid]);

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <Due label={t('Scan to pay')} amount={asked.amount} currency={currency} />
      {asked.qrImage ? (
        <img src={imageOf(asked.qrImage)} alt={t('Payment QR code')} className="size-48" />
      ) : (
        <p className="text-sm text-muted-foreground">
          {t('No payment link is available yet. The payment gateway sent no link or QR code.')}
        </p>
      )}
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-4" />
        {t('Waiting for the payment…')}
      </p>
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

/**
 * Takes the table's payment: cash, a card or more than one way, then what is left by QR code if
 * it is on. The check closes on its own folio, which closes once paid.
 */
const Payer = ({ check, onDone }: { check: CheckRecord; onDone: () => void }) => {
  const { t } = useTranslation('pms');
  const { recorded, online } = usePaymentMethods();
  const methods: Method[] = [...recorded, ...(online ? ['invoice' as const] : [])];
  const [method, setMethod] = useState<Method>(methods[0] ?? 'cash');
  const [tendered, setTendered] = useState<Tender[]>([]);
  const [asked, setAsked] = useState<Requested>();
  const [paid, setPaid] = useState(false);
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const after = useAfterSave();
  const pay = useMutation(orpc.check.pay.mutationOptions(after));
  const bill = useMutation(orpc.check.bill.mutationOptions(after));
  const request = useMutation(orpc.payment.request.mutationOptions(after));
  // Billed on its own folio already, what an earlier payment left is what is still to pay.
  const owed = check.folioId && !check.reservationId ? (check.balance ?? check.due) : check.due;
  const handed = tendered.reduce((sum, tender) => sum + tender.amount, 0);
  const left = Math.max(owed - handed, 0);
  const change = tendered.reduce((sum, tender) => sum + tender.given - tender.amount, 0);
  const busy = pay.isPending || bill.isPending || request.isPending;
  const payments = tendered.map(({ method: by, amount }) => ({ method: by, amount }));

  const settle = () =>
    pay.mutate({ id: check.id, payments, idempotencyKey }, { onSuccess: () => setPaid(true) });

  const ask = (folioId: string | null) =>
    request.mutate({ folioId: folioId ?? '', amount: left }, { onSuccess: setAsked });

  const askQr = () => {
    // Billed already when an earlier ask failed: the folio waits for the rest.
    if (check.folioId) ask(check.folioId);
    else if (payments.length) {
      pay.mutate(
        { id: check.id, payments, idempotencyKey },
        { onSuccess: (closed) => ask(closed.folioId) },
      );
    } else bill.mutate({ id: check.id }, { onSuccess: (closed) => ask(closed.folioId) });
  };

  if (paid) return <DoneStage check={check} change={change} onDone={onDone} />;

  if (asked) {
    return <QrStage asked={asked} currency={check.currency} onPaid={() => setPaid(true)} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <Due label={t('To pay')} amount={owed} currency={check.currency} />
      <TenderList
        tendered={tendered}
        currency={check.currency}
        onRemove={(id) => setTendered((now) => now.filter((tender) => tender.id !== id))}
      />
      {left > 0 && (
        <>
          {tendered.length > 0 && (
            <Due label={t('Left to pay')} amount={left} currency={check.currency} />
          )}
          <MethodPicker methods={methods} chosen={method} onChoose={setMethod} />
          {method !== 'invoice' && (
            <TenderEntry
              key={`${method}-${left}`}
              method={method}
              left={left}
              currency={check.currency}
              onAdd={(tender) => setTendered((now) => [...now, tender])}
            />
          )}
        </>
      )}
      {change > 0 && (
        <Due label={t('Change to give back')} amount={change} currency={check.currency} />
      )}
      <ErrorText error={pay.error ?? bill.error ?? request.error} />
      {left === 0 && (
        <Button disabled={busy} onClick={settle}>
          {t('Take the payment')}
        </Button>
      )}
      {left > 0 && method === 'invoice' && (
        <Button disabled={busy} onClick={askQr}>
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
