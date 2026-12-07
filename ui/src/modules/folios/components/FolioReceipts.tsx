import { printPage } from '~/lib/printPage.ts';
import { IconMail, IconPrinter, IconReceipt, IconSend } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { cn, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { LineRow } from '~/components/LineRow.tsx';
import { ActionsMenu } from '~/components/Actions.tsx';
import { PanelForm, RowInput, RowSwitch } from '~/components/Panel.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { FolioDetail } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useErrorText } from '~/lib/errors.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { ReceiptErrorText } from '@/folios/components/ReceiptError.tsx';
import type { Payment } from '@/folios/types/folio.ts';
import type { Receipt } from '@/folios/types/receipt.ts';
import { receiptOf, buyerOf, inForce } from '@/folios/utils/receiptValues.ts';

export const ReceiptRows = ({ buyer }: { buyer?: string }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RowInput
        label={t('Receipt for')}
        hint={t(
          'receipt-for-hint',
          'A company register number, or an eBarimt consumer number. Empty: a person',
        )}
        icon={FIELD_ICONS.folio}
        name="receiptFor"
        maxLength={14}
        defaultValue={buyer}
      />
      <RowSwitch
        label={t('No eBarimt receipt')}
        hint={t('no-receipt-hint', 'This payment gets no tax receipt')}
        icon={FIELD_ICONS.folio}
        name="noReceipt"
      />
    </>
  );
};

export const ReceiptBuyerForm = ({ payment, done }: { payment: Payment; done: () => void }) => {
  const setBuyer = useMutation(orpc.receipt.setBuyer.mutationOptions(useAfterSave(done)));

  // The buyer the receipt in force names, so saving unchanged keeps a company's receipt.
  const receipts = useQuery(
    orpc.receipt.list.queryOptions({ input: { folioId: payment.folioId } }),
  );

  const current = receipts.data?.find(
    (receipt) =>
      receipt.invoiceId !== null && receipt.invoiceId === payment.invoiceId && inForce(receipt),
  );

  return (
    <PanelForm
      save={(form) => setBuyer.mutateAsync({ paymentId: payment.id, ...receiptOf(form) })}
      onCancel={done}
      changed={receipts.isSuccess && !current}
      pending={setBuyer.isPending}
      error={setBuyer.error ?? receipts.error}
    >
      {receipts.isSuccess && (
        <ReceiptRows buyer={current?.customerTin ?? current?.consumerNo ?? undefined} />
      )}
    </PanelForm>
  );
};

const ReceiptDetail = ({ receipt }: { receipt: Receipt }) => {
  const { t } = useTranslation('pms');

  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <StatusBadge status={receipt.inactiveAt ? 'cancelled' : receipt.status} />
      {buyerOf(receipt) && <span className="truncate">{buyerOf(receipt)}</span>}
      {receipt.lottery && <span>{`${t('Lottery')} ${receipt.lottery}`}</span>}
      {/* Core's words, often English, after the member's own sentence, as on the payment's row. */}
      {receipt.error && (
        <span
          className={cn(
            'flex min-w-0 flex-wrap gap-x-1.5',
            receipt.status === 'unconfirmed' ? 'text-warning-text' : 'text-destructive-text',
          )}
        >
          <ReceiptErrorText error={receipt.error} unconfirmed={receipt.status === 'unconfirmed'} />
        </span>
      )}
    </span>
  );
};

/** Prints a receipt through the browser's print dialog, in the organisation's template. */
export const useReceiptPrint = () => {
  const { t } = useTranslation('pms');
  const errorText = useErrorText();

  return useMutation(
    orpc.receipt.print.mutationOptions({
      onSuccess: ({ html }) =>
        printPage(html).catch(() => {
          toast({ variant: 'destructive', title: t('The receipt didn’t print. Try again.') });
        }),
      onError: (error) => {
        toast({ variant: 'destructive', title: errorText(error) });
      },
    }),
  );
};

const ReceiptActions = ({
  folioId,
  receipt,
  payment,
  onEmail,
}: {
  folioId: string;
  receipt: Receipt;
  payment?: Payment;
  onEmail: (receipt: Receipt) => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const resend = useMutation(orpc.receipt.resend.mutationOptions(useAfterChange()));
  const print = useReceiptPrint();

  return (
    <ActionsMenu
      label={t('Receipt actions')}
      actions={[
        {
          label: t('Print'),
          icon: IconPrinter,
          hidden: !inForce(receipt) || print.isPending,
          onClick: () => print.mutate({ folioId, id: receipt.id }),
        },
        {
          label: t('Send by email'),
          icon: IconMail,
          hidden: !inForce(receipt) || !can('pms.payment.manage'),
          onClick: () => onEmail(receipt),
        },
        {
          label: t('Send again'),
          icon: IconSend,
          hidden:
            !payment ||
            receipt.status !== 'failed' ||
            !can('pms.payment.manage') ||
            resend.isPending,
          onClick: () => payment && resend.mutate({ paymentId: payment.id }),
        },
      ]}
    />
  );
};

/** Emails a receipt; the address starts as the folio guest's. */
export const EmailReceiptForm = ({
  folio,
  receipt,
  done,
}: {
  folio: FolioDetail;
  receipt: Receipt;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  const guest = useQuery({
    ...orpc.guest.get.queryOptions({ input: { customerId: folio.customerId ?? '' } }),
    enabled: Boolean(folio.customerId) && can('pms.guest.view'),
  });

  const email = useMutation(
    orpc.receipt.email.mutationOptions(
      useAfterSave(() => {
        toast({ title: t('Receipt emailed') });
        done();
      }),
    ),
  );

  return (
    <PanelForm
      save={(form) => email.mutate({ id: receipt.id, folioId: folio.id, to: text(form, 'to') })}
      onCancel={done}
      pending={email.isPending}
      error={email.error}
      submit={t('Send')}
    >
      {/* Shown once the guest's address is known, so it never replaces what was typed. */}
      {!guest.isLoading && (
        <RowInput
          label={t('Email')}
          icon={FIELD_ICONS.email}
          name="to"
          type="email"
          required
          maxLength={320}
          defaultValue={guest.data?.email ?? ''}
        />
      )}
    </PanelForm>
  );
};

/** The folio's eBarimt receipts, which core issues once a payment request is paid. */
export const FolioReceipts = ({
  folio,
  onRows,
  onEmail,
}: {
  folio: FolioDetail;
  /** The invoices whose current receipt a payment row prints or sends again, left out here. */
  onRows: ReadonlySet<string>;
  onEmail: (receipt: Receipt) => void;
}) => {
  const { t } = useTranslation('pms');
  const receipts = useQuery(orpc.receipt.list.queryOptions({ input: { folioId: folio.id } }));

  // Returns and replaced receipts stay listed: the rows stand for the current one only.
  const onRow = (receipt: Receipt) =>
    receipt.kind === 'put' &&
    !receipt.inactiveAt &&
    receipt.invoiceId !== null &&
    onRows.has(receipt.invoiceId);

  const listed = receipts.data?.filter((receipt) => !onRow(receipt));

  // A refusal is said: receipts come through core, which a read-only plan does not allow.
  if (receipts.error) {
    return (
      <ErrorText
        error={receipts.error}
        lead={t('ebarimt-receipts-failed', 'The eBarimt receipts could not be read.')}
        onRetry={() => void receipts.refetch()}
        retrying={receipts.isFetching}
      />
    );
  }

  // Every receipt is on its payment's row, or there is nothing to list.
  if (!listed?.length && (onRows.size || !folio.payments.length)) return null;

  return (
    <section aria-label={t('eBarimt receipts')} className="flex flex-col gap-1">
      <h3 className="flex items-center gap-1.5 px-2 pt-2 text-xs font-medium text-muted-foreground">
        <IconReceipt className="size-3.5" />
        {t('eBarimt receipts')}
      </h3>
      {receipts.isSuccess && !listed?.length && (
        <p className="px-2 pb-2 text-sm text-muted-foreground">
          {t('folio-no-receipts', 'No eBarimt has been issued for this folio.')}
        </p>
      )}
      <ul className="flex flex-col">
        {listed?.map((receipt) => (
          <LineRow
            key={receipt.id}
            muted={Boolean(receipt.inactiveAt)}
            name={receipt.kind === 'return' ? t('Return') : (receipt.billId ?? t('Receipt'))}
            amount={<Money amount={receipt.totalAmount} currency={folio.currency} />}
            detail={<ReceiptDetail receipt={receipt} />}
            date={<DateTimeText propertyId={folio.propertyId} value={receipt.createdAt} />}
            actions={
              <ReceiptActions
                folioId={folio.id}
                receipt={receipt}
                payment={folio.payments.find(
                  (payment) =>
                    receipt.invoiceId !== null &&
                    (payment.receiptInvoiceId ?? payment.invoiceId) === receipt.invoiceId,
                )}
                onEmail={onEmail}
              />
            }
          />
        ))}
      </ul>
    </section>
  );
};
