import { IconArrowLeft, IconQrcodeOff } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useLabel } from '~/lib/format.ts';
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
import { type Method, MethodPicker, type Tender, TenderEntry, TenderList } from './PayTender.tsx';

/**
 * The QR code for what is left, until the guest's bank pays it. Asking stops once the payment is
 * final or can't be asked about: an expired or failed one goes back to choosing how to pay. Core's
 * test gateway sends no QR code: the cashier pays its invoice here instead.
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
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" />
          {t('Waiting for the payment…')}
        </div>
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
  const { recorded, online } = usePaymentMethods(check.propertyId);

  const gateways = useQuery(
    orpc.payment.gateways.queryOptions({ input: { propertyId: check.propertyId } }),
  );

  const methods: Method[] = [...recorded, ...(online ? ['invoice' as const] : [])];
  const [method, setMethod] = useState<Method>(methods[0] ?? 'cash');

  const {
    tendered,
    setTendered,
    owed,
    left,
    change,
    asked,
    paid,
    busy,
    error,
    billedFolio,
    paymentIds,
    ...act
  } = usePayCheck(check);

  if (paid) {
    return (
      <DoneStage
        check={check}
        change={change}
        billedFolio={billedFolio}
        paymentIds={paymentIds}
        onDone={onDone}
      />
    );
  }

  if (asked) {
    return (
      <QrStage
        asked={asked}
        test={atTestGateway(gateways.data ?? [], asked.gatewayId)}
        currency={check.currency}
        onPaid={act.qrPaid}
        onBack={act.qrBack}
      />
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
      <ShiftNeeded error={error} propertyId={check.propertyId} />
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

  return (
    <>
      <header className="flex items-center gap-2 border-b p-3">
        <Button variant="ghost" size="icon" aria-label={t('Back')} onClick={onClose}>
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
        <Payer key={check.id} check={check} onDone={onDone} />
      </div>
    </>
  );
};
