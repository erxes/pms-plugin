import { IconQrcode } from '@tabler/icons-react';
import { RowAmount } from '~/components/AmountRow.tsx';
import { Blank } from '~/components/Blank.tsx';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, fromAmountInput, useMoney } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PanelForm, RowInput, RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { optionalInt, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { usePaymentMethods } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { ReceiptRows } from './FolioReceipts.tsx';
import { PaymentRecorded, RequestedReceipt } from './PaymentDone.tsx';
import { receiptOf } from '@/folios/utils/receiptValues.ts';
import type { FormProps, Requested } from '@/folios/types/paymentForm.ts';
import { dueOf, amountOf, imageOf } from '@/folios/utils/paymentValues.ts';
import { ShiftNeeded } from '@/shifts/components/ShiftNeeded.tsx';

export const RecordPaymentForm = ({ folio, amountDue, depositOwed, done }: FormProps) => {
  const { t } = useTranslation('pms');
  // Saved, the form gives way to the payment and its eBarimt; Done closes it.
  const record = useMutation(orpc.payment.record.mutationOptions(useAfterSave()));
  const { recorded } = usePaymentMethods(folio.propertyId);
  const first = recorded[0];
  const money = useMoney();
  const amount = depositOwed === 0 ? '' : dueOf(folio, amountDue ?? depositOwed);
  // One key for this form: a double press records the payment once.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  // A deposit before check-in is paid ahead of its charges, so more than the balance is taken
  // and the row only says how much the folio will owe the guest.
  const [typed, setTyped] = useState(amount);

  const over =
    typed && depositOwed === undefined
      ? fromAmountInput(typed, folio.currency) - Math.max(folio.totals.balance, 0)
      : 0;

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

  if (record.data) {
    return <PaymentRecorded payment={record.data} currency={folio.currency} done={done} />;
  }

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
      <RowAmount
        label={t('Amount')}
        currency={folio.currency}
        range="positive"
        name="amount"
        required
        defaultValue={amount}
        max={amountDue === undefined ? undefined : amount}
        onChange={(event) => setTyped(event.target.value)}
        hint={
          over > 0
            ? t(
                'overpay-hint',
                'This is {{over}} more than the balance: the folio will owe the guest {{over}}',
                {
                  over: money(over, folio.currency),
                },
              )
            : undefined
        }
      />
      <RowInput label={t('Reference')} icon={FIELD_ICONS.code} name="reference" />
      <ShiftNeeded error={record.error} propertyId={folio.propertyId} />
    </PanelForm>
  );
};

const PaymentLink = ({ requested, done }: { requested: Requested; done: () => void }) => {
  const { t } = useTranslation('pms');
  const nothingToShow = !requested.qrImage && !requested.shortUrl && !requested.links.length;

  return (
    <div className="flex flex-col items-start gap-3 p-3 text-xs">
      <p>{t('The payment request was made. It is pending under Payments.')}</p>
      {nothingToShow && (
        <Blank
          icon={IconQrcode}
          title={t('no-payment-link', 'No payment link yet')}
          hint={t('no-payment-link-hint', 'The payment gateway sent no link or QR code.')}
        />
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
      <RequestedReceipt requested={requested} />
      <Button variant="outline" size="sm" onClick={done}>
        {t('Done')}
      </Button>
    </div>
  );
};

/** A gateway by its kind (`QPay`), with its account's name when two share the kind. */
const gatewayNames = (gateways: { id: string; name: string; integrationName: string }[]) =>
  Object.fromEntries(
    gateways.map((gateway) => [
      gateway.id,
      gateways.filter((other) => other.integrationName === gateway.integrationName).length > 1
        ? `${gateway.integrationName} · ${gateway.name}`
        : gateway.integrationName,
    ]),
  );

export const RequestPaymentForm = ({ folio, amountDue, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const request = useMutation(orpc.payment.request.mutationOptions(useAfterSave()));

  const gateways = useQuery(
    orpc.payment.gateways.queryOptions({ input: { propertyId: folio.propertyId } }),
  );

  const live = gateways.data ?? [];
  const offered = live.filter((gateway) => gateway.offered);
  // The property's gateways; offering none, any active one or the organisation's default.
  const choices = offered.length ? offered : live;
  const amount = dueOf(folio, amountDue);

  const save = (form: FormData) =>
    request.mutate({
      folioId: folio.id,
      amount: amountOf(form, folio.currency),
      expiresInMinutes: optionalInt(form, 'expiresInMinutes') ?? undefined,
      gatewayId: text(form, 'gatewayId') || undefined,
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
      {choices.length > 0 && (
        <RowSelect
          label={t('Gateway')}
          icon={FIELD_ICONS.paymentMethod}
          name="gatewayId"
          options={choices.map((gateway) => gateway.id)}
          names={gatewayNames(choices)}
          defaultValue={offered[0]?.id}
          placeholder={t('Organisation default')}
        />
      )}
      <RowAmount
        label={t('Amount')}
        currency={folio.currency}
        range="positive"
        name="amount"
        required={amountDue !== undefined}
        defaultValue={amount}
        max={amountDue === undefined ? undefined : amount}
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
