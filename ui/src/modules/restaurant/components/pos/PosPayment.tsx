import { IconArrowLeft, IconQrcodeOff } from '@tabler/icons-react';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { Button, Spinner } from 'erxes-ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useLabel } from '~/lib/format.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { usePaymentMethods } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { TestPayment } from '@/folios/components/PaymentDone.tsx';
import { useAwaitPayment } from '@/folios/hooks/useAwaitPayment.ts';
import { atTestGateway, imageOf } from '@/folios/utils/paymentValues.ts';
import { usePayCheck, type Requested } from '@/restaurant/hooks/usePayCheck.ts';
import type { CheckRecord } from '@/restaurant/types.ts';
import { DoneStage } from './PayDone.tsx';
import { Due } from './PayDue.tsx';
import { ShiftNeeded } from '@/shifts/components/ShiftNeeded.tsx';
import { KeyedEntry, type Method, MethodPicker, type Tender, TenderList } from './PayTender.tsx';
import { PosReceipt } from './PosReceipt.tsx';
import { keyedTender } from '@/restaurant/utils/pay.ts';

/**
 * The QR code for what is left, until the guest's bank pays it. Asking stops once the payment is
 * final or can't be asked about: an expired or failed one goes back to choosing how to pay. Core's
 * test gateway sends no QR code: the cashier pays its invoice here instead. A guest who changes
 * their mind has the payment cancelled; one the bank took meanwhile still counts as paid.
 */
const QrStage = ({
  asked,
  test,
  currency,
  onPaid,
  onBack,
}: {
  asked: Requested;
  /** Made at core's test gateway. */
  test: boolean;
  currency: string;
  onPaid: () => void;
  onBack: () => void;
}) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const { status, waiting, error, ask } = useAwaitPayment(asked.id, onPaid);

  const cancel = useMutation(
    orpc.payment.cancel.mutationOptions(
      useAfterSave(({ status: left }: { status: string }) =>
        left === 'paid' ? onPaid() : onBack(),
      ),
    ),
  );

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <Due label={t('Scan to pay')} amount={asked.amount} currency={currency} />
      {asked.qrImage && (
        <img src={imageOf(asked.qrImage)} alt={t('Payment QR code')} className="size-48" />
      )}
      {!asked.qrImage && !test && (
        <Blank
          icon={IconQrcodeOff}
          title={t('pay-no-qr', 'No QR code to scan')}
          hint={t(
            'pay-no-qr-hint',
            'The payment gateway sent no QR code. Go back and pay another way.',
          )}
        />
      )}
      {waiting && test && asked.invoiceId && (
        <TestPayment invoiceId={asked.invoiceId} onPaid={ask} />
      )}
      {waiting ? (
        <>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner className="size-4" />
            {t('Waiting for the payment…')}
          </div>
          <ErrorText error={cancel.error} />
          <Button
            variant="outline"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate({ paymentId: asked.id })}
          >
            {t('Cancel')}
          </Button>
        </>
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

/**
 * Takes the table's payment: cash, a card or more than one way, then what is left by QR code if
 * it is on. The keypad holds the next tender: a part of the bill is added to the split, the rest
 * takes the payment at once. The check closes on its own folio, which closes once paid.
 */
const Payer = ({ check, onDone }: { check: CheckRecord; onDone: () => void }) => {
  const { recorded, online } = usePaymentMethods(check.propertyId);

  const gateways = useQuery(
    orpc.payment.gateways.queryOptions({
      input: online ? { propertyId: check.propertyId } : skipToken,
    }),
  );

  const methods: Method[] = [...recorded, ...(online ? ['invoice' as const] : [])];
  const payment = usePayCheck(check);

  if (payment.paid) {
    return (
      <DoneStage
        check={check}
        change={payment.change}
        billedFolio={payment.billedFolio}
        paymentIds={payment.paymentIds}
        onDone={onDone}
      />
    );
  }

  if (payment.asked) {
    return (
      <QrStage
        asked={payment.asked}
        test={atTestGateway(gateways.data ?? [], payment.asked.gatewayId)}
        currency={check.currency}
        onPaid={payment.qrPaid}
        onBack={payment.qrBack}
      />
    );
  }

  return <TenderStage check={check} methods={methods} payment={payment} />;
};

/** The keypad's amount as the next tender, once it is more than nothing and allowed. */
const useKeyed = (method: Method, typed: string, left: number, currency: string) => {
  const keyed =
    method === 'invoice' ? null : { method, ...keyedTender(typed, method, left, currency) };

  const usable = keyed && keyed.amount > 0 && !keyed.tooMuch ? keyed : null;

  const tender = (): Tender[] =>
    usable && left > 0
      ? [
          {
            id: crypto.randomUUID(),
            method: usable.method,
            amount: usable.amount,
            given: usable.given,
          },
        ]
      : [];

  return { keyed, usable, tender };
};

/** The tenders so far, the way and the amount of the next one, and the buttons that take them. */
const TenderStage = ({
  check,
  methods,
  payment,
}: {
  check: CheckRecord;
  methods: Method[];
  payment: ReturnType<typeof usePayCheck>;
}) => {
  const { t } = useTranslation('pms');
  const [method, setMethod] = useState<Method>(methods[0] ?? 'cash');
  const [typed, setTyped] = useState('');
  const { tendered, setTendered, owed, left, change, busy, error } = payment;
  const { keyed, usable, tender } = useKeyed(method, typed, left, check.currency);
  const covers = left === 0 || usable?.amount === left;
  const giving = change + (usable && left > 0 ? usable.given - usable.amount : 0);

  const choose = (next: Method) => {
    setMethod(next);
    setTyped('');
  };

  return (
    <div className="flex flex-col gap-4">
      <Due label={t('To pay')} amount={owed} currency={check.currency} />
      <TenderList
        tendered={tendered}
        currency={check.currency}
        onRemove={(id) => setTendered((now) => now.filter((one) => one.id !== id))}
      />
      {left > 0 && (
        <>
          {tendered.length > 0 && (
            <Due label={t('Left to pay')} amount={left} currency={check.currency} />
          )}
          <MethodPicker methods={methods} chosen={method} onChoose={choose} />
          {keyed && (
            <KeyedEntry
              method={keyed.method}
              typed={typed}
              onTyped={setTyped}
              left={left}
              currency={check.currency}
            />
          )}
        </>
      )}
      {giving > 0 && (
        <Due label={t('Change to give back')} amount={giving} currency={check.currency} />
      )}
      <ErrorText error={error} />
      <ShiftNeeded error={error} propertyId={check.propertyId} />
      {usable && !covers && (
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setTendered((now) => [...now, ...tender()]);
            setTyped('');
          }}
        >
          {t('pos-pay-split', 'Add and pay the rest another way')}
        </Button>
      )}
      {covers && method !== 'invoice' && (
        <Button size="lg" disabled={busy} onClick={() => payment.settle(tender())}>
          {t('Take the payment')}
        </Button>
      )}
      {left === 0 && method === 'invoice' && (
        <Button size="lg" disabled={busy} onClick={() => payment.settle([])}>
          {t('Take the payment')}
        </Button>
      )}
      {left > 0 && method === 'invoice' && (
        <Button size="lg" disabled={busy} onClick={payment.askQr}>
          {t('Show the QR code')}
        </Button>
      )}
    </div>
  );
};

/**
 * The payment takes the whole register: the amount due, the ways to pay and the keypad on the
 * left, the check being paid on the right, so the lines stay in sight while the money is counted.
 */
export const PosPayment = ({
  check,
  onClose,
  onDone,
}: {
  check: CheckRecord;
  onClose: () => void;
  onDone: () => void;
}) => {
  const { t } = useTranslation('pms');
  const back = useRef<HTMLButtonElement>(null);

  // Pay, which had focus, is gone: focus moves to the payment's first control, not the page.
  useEffect(() => back.current?.focus(), []);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
      <section
        aria-label={t('Payment')}
        className="flex min-h-0 min-w-0 flex-1 flex-col bg-muted/30"
      >
        <header className="flex items-center gap-2 border-b bg-background p-3">
          <Button ref={back} variant="ghost" size="icon" aria-label={t('Back')} onClick={onClose}>
            <IconArrowLeft />
          </Button>
          <h2 className="text-base font-semibold">
            {t('Pay {{check}}', {
              check: check.tableName
                ? t('Table {{table}}', { table: check.tableName })
                : check.number,
            })}
          </h2>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="mx-auto w-full max-w-md">
            <Payer key={check.id} check={check} onDone={onDone} />
          </div>
        </div>
      </section>
      <PosReceipt check={check} className="hidden border-s lg:flex lg:w-96 lg:flex-none xl:w-112" />
    </div>
  );
};
