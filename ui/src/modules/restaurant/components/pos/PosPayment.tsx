import { IconArrowLeft } from '@tabler/icons-react';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Button, Skeleton } from 'erxes-ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { usePaymentMethods } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { atTestGateway } from '@/folios/utils/paymentValues.ts';
import { type OpenQr, useOpenQr } from '@/restaurant/hooks/useOpenQr.ts';
import { usePayCheck } from '@/restaurant/hooks/usePayCheck.ts';
import type { CheckRecord } from '@/restaurant/types.ts';
import { DoneStage } from './PayDone.tsx';
import { Due } from './PayDue.tsx';
import { ShiftNeeded } from '@/shifts/components/ShiftNeeded.tsx';
import { KeyedEntry, type Method, MethodPicker, type Tender, TenderList } from './PayTender.tsx';
import { QrDialog, QrStage } from './QrStage.tsx';
import { PosReceipt } from './PosReceipt.tsx';
import { keyedTender } from '@/restaurant/utils/pay.ts';

const usePayTitle = (check: CheckRecord) => {
  const { t } = useTranslation('pms');

  return t('Pay {{check}}', {
    check: check.tableName ? t('Table {{table}}', { table: check.tableName }) : check.number,
  });
};

/**
 * Takes the table's payment: cash, a card or more than one way, then what is left by QR code if
 * it is on. The keypad holds the next tender: a part of the bill is added to the split, the rest
 * takes the payment at once. The check closes on its own folio, which closes once paid.
 */
const Payer = ({ check, onDone }: { check: CheckRecord; onDone: () => void }) => {
  const title = usePayTitle(check);
  const { recorded, online } = usePaymentMethods(check.propertyId);

  const gateways = useQuery(
    orpc.payment.gateways.queryOptions({
      input: online ? { propertyId: check.propertyId } : skipToken,
    }),
  );

  const methods: Method[] = [...recorded, ...(online ? ['invoice' as const] : [])];
  const payment = usePayCheck(check);
  const open = useOpenQr(check);
  // A code the gateway could not cancel, left so the money can be taken another way.
  const [leftOpen, setLeftOpen] = useState<string>();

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
      <QrDialog
        title={title}
        asked={payment.asked}
        test={atTestGateway(gateways.data ?? [], payment.asked.gatewayId)}
        currency={check.currency}
        onPaid={payment.qrPaid}
        onBack={() => void payment.qrBack()}
        onLeave={() => {
          setLeftOpen(payment.asked?.id);
          void payment.qrBack();
        }}
      />
    );
  }

  if (open.loading) return <Skeleton className="h-48" />;

  if (open.qr && open.qr.id !== leftOpen) {
    return (
      <EarlierQr
        key={open.qr.id}
        qr={open.qr}
        payment={payment}
        currency={check.currency}
        onLeave={setLeftOpen}
      />
    );
  }

  if (open.error) return <ErrorText error={open.error} />;

  return <TenderStage check={check} methods={methods} payment={payment} />;
};

/** The code an earlier screen asked for. Its folio may be read again before `onPaid` is called. */
const EarlierQr = ({
  qr,
  payment,
  currency,
  onLeave,
}: {
  qr: OpenQr;
  payment: ReturnType<typeof usePayCheck>;
  currency: string;
  onLeave: (paymentId: string) => void;
}) => {
  // Compared while the code is unpaid: once it is, what is owed has gone down by it.
  const [whole] = useState(qr.amount >= payment.owed);

  return (
    <QrStage
      asked={qr}
      earlier
      currency={currency}
      onPaid={() => payment.openPaid(qr.id, whole)}
      onBack={() => void payment.qrBack()}
      onLeave={() => onLeave(qr.id)}
    />
  );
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
  const [chosen, setMethod] = useState<Method>();
  // The ways to pay may come after the screen does, so the first is read, not kept.
  const method = chosen ?? methods[0] ?? 'cash';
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
        busy={busy}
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
      {covers && (
        <Button size="lg" disabled={busy} onClick={() => payment.settle(tender())}>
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
  const title = usePayTitle(check);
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
          <h2 className="text-base font-semibold">{title}</h2>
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
