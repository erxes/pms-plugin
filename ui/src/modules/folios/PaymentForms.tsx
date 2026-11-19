import { useMutation } from '@tanstack/react-query';
import { Button, fromAmountInput, toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { DetailRow, PanelForm, RowInput, RowSelect, RowSwitch } from '~/components/Panel.tsx';
import type { FolioDetail, Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, optionalInt, text } from '~/lib/form.ts';
import { useLabel } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { usePaymentMethods } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { ReasonRow } from './ChargeForms.tsx';
import { ReceiptRows, receiptOf } from './FolioReceipts.tsx';
import type { Payment } from './types.ts';

const dueOf = (folio: FolioDetail) =>
  toAmountInput(Math.max(folio.totals.balance, 0), folio.currency);

const amountOf = (form: FormData, currency: string) => {
  const value = text(form, 'amount');

  return value ? fromAmountInput(value, currency) : undefined;
};

interface FormProps {
  folio: FolioDetail;
  done: () => void;
}

export const RecordPaymentForm = ({ folio, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const record = useMutation(orpc.payment.record.mutationOptions(useAfterChange(done)));
  const { recorded } = usePaymentMethods();
  const first = recorded[0];
  // One key for this form: a double press records the payment once.
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  const save = (form: FormData) => {
    const method = recorded.find((on) => on === text(form, 'method'));

    if (!method) return;

    record.mutate({
      folioId: folio.id,
      method,
      amount: fromAmountInput(text(form, 'amount'), folio.currency),
      reference: text(form, 'reference'),
      idempotencyKey,
    });
  };

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={record.isPending}
      error={record.error}
      submit={t('Record')}
    >
      <RowSelect
        label={t('Method')}
        icon={FIELD_ICONS.paymentMethod}
        name="method"
        options={recorded}
        defaultValue={first}
      />
      <RowInput
        label={t('Amount')}
        unit={folio.currency}
        icon={FIELD_ICONS.amount}
        name="amount"
        type="number"
        min={0.01}
        step="0.01"
        required
        defaultValue={dueOf(folio)}
      />
      <RowInput label={t('Reference')} icon={FIELD_ICONS.code} name="reference" />
    </PanelForm>
  );
};

type Requested = Outputs['payment']['request'];

const imageOf = (qr: string) =>
  qr.startsWith('data:') || qr.startsWith('http') ? qr : `data:image/png;base64,${qr}`;

const PaymentLink = ({ requested, done }: { requested: Requested; done: () => void }) => {
  const { t } = useTranslation('pms');
  const nothingToShow = !requested.qrImage && !requested.shortUrl && !requested.links.length;

  return (
    <div className="flex flex-col items-start gap-3 p-3 text-xs">
      <p>{t('The payment request was made. It is pending under Payments.')}</p>
      {nothingToShow && (
        <p className="text-muted-foreground">
          {t('No payment link is available yet. The payment gateway sent no link or QR code.')}
        </p>
      )}
      {requested.qrImage && (
        <img src={imageOf(requested.qrImage)} alt={t('Payment QR code')} className="size-48" />
      )}
      {requested.shortUrl && (
        <a href={requested.shortUrl} target="_blank" rel="noreferrer" className="underline">
          {requested.shortUrl}
        </a>
      )}
      {requested.links.map((link) => (
        <a key={link.link} href={link.link} target="_blank" rel="noreferrer" className="underline">
          {link.name}
        </a>
      ))}
      <Button variant="outline" size="sm" onClick={done}>
        {t('Done')}
      </Button>
    </div>
  );
};

export const RequestPaymentForm = ({ folio, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const request = useMutation(orpc.payment.request.mutationOptions(useAfterChange()));

  const save = (form: FormData) =>
    request.mutate({
      folioId: folio.id,
      amount: amountOf(form, folio.currency),
      expiresInMinutes: optionalInt(form, 'expiresInMinutes') ?? undefined,
      ...receiptOf(form),
    });

  if (request.data) return <PaymentLink requested={request.data} done={done} />;

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={request.isPending}
      error={request.error}
      submit={t('Request')}
    >
      <RowInput
        label={t('Amount')}
        unit={folio.currency}
        icon={FIELD_ICONS.amount}
        name="amount"
        type="number"
        min={0.01}
        step="0.01"
        defaultValue={dueOf(folio)}
      />
      <RowInput
        label={t('Expires in')}
        unit={t('min')}
        icon={FIELD_ICONS.time}
        name="expiresInMinutes"
        type="number"
        min={1}
      />
      <ReceiptRows />
    </PanelForm>
  );
};

const PaymentRow = ({ payment, currency }: { payment: Payment; currency: string }) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();

  return (
    <DetailRow label={t('Payment')} icon={FIELD_ICONS.amount}>
      <Money amount={payment.amount} currency={currency} />
      {` · ${valueName(payment.method)}`}
    </DetailRow>
  );
};

export const RemovePaymentForm = ({
  payment,
  currency,
  done,
}: {
  payment: Payment;
  currency: string;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const remove = useMutation(orpc.payment.cancelRecorded.mutationOptions(useAfterChange(done)));

  return (
    <PanelForm
      save={(form) => remove.mutate({ paymentId: payment.id, reason: text(form, 'reason') })}
      onCancel={done}
      pending={remove.isPending}
      error={remove.error}
      submit={t('Remove')}
    >
      <PaymentRow payment={payment} currency={currency} />
      <ReasonRow />
    </PanelForm>
  );
};

export const RefundForm = ({
  payment,
  currency,
  done,
}: {
  payment: Payment;
  currency: string;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const refund = useMutation(orpc.payment.refund.mutationOptions(useAfterChange(done)));
  const left = toAmountInput(payment.paidAmount - payment.refundedAmount, currency);

  const save = (form: FormData) =>
    refund.mutate({
      paymentId: payment.id,
      amount: amountOf(form, currency),
      reason: text(form, 'reason'),
      manual: checked(form, 'manual'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={refund.isPending}
      error={refund.error}
      submit={t('Refund')}
    >
      <PaymentRow payment={payment} currency={currency} />
      <RowInput
        label={t('Amount')}
        unit={currency}
        icon={FIELD_ICONS.amount}
        name="amount"
        type="number"
        min={0.01}
        max={left}
        step="0.01"
        defaultValue={left}
      />
      <RowSwitch
        label={t('Refunded by hand')}
        hint={t('manual-refund-hint', 'The money went back outside the payment gateway')}
        icon={FIELD_ICONS.paymentMethod}
        name="manual"
      />
      <ReasonRow />
    </PanelForm>
  );
};
