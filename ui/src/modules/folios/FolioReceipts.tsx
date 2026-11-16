import { IconReceipt, IconSend } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { LineRow } from '~/components/LineRow.tsx';
import { ActionsMenu, PanelForm, RowInput, RowSwitch } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { FolioDetail, Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { Payment } from './types.ts';

type Receipt = Outputs['receipt']['list'][number];

/**
 * The receipt a payment gets: none when "No eBarimt receipt" is on, otherwise
 * for whoever the one field names. 8 digits is a person's consumer number,
 * anything else a company's register or tax number; empty is a person.
 */
export const receiptOf = (form: FormData) => {
  if (checked(form, 'noReceipt')) return { taxReceipt: false };

  const value = text(form, 'receiptFor');

  if (!value) return { taxReceipt: true };

  return {
    taxReceipt: true,
    taxBuyer: /^\d{8}$/u.test(value) ? { consumerNo: value } : { companyNo: value },
  };
};

export const ReceiptRows = () => {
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
  const { t } = useTranslation('pms');
  const setBuyer = useMutation(orpc.receipt.setBuyer.mutationOptions(useAfterChange(done)));

  return (
    <PanelForm
      save={(form) => setBuyer.mutate({ paymentId: payment.id, ...receiptOf(form) })}
      onCancel={done}
      pending={setBuyer.isPending}
      error={setBuyer.error}
      submit={t('Save')}
    >
      <ReceiptRows />
    </PanelForm>
  );
};

const buyerOf = (receipt: Receipt) =>
  receipt.customerName ?? receipt.customerTin ?? receipt.consumerNo;

const ReceiptDetail = ({ receipt }: { receipt: Receipt }) => {
  const { t } = useTranslation('pms');

  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <StatusBadge status={receipt.inactiveAt ? 'cancelled' : receipt.status} />
      {buyerOf(receipt) && <span className="truncate">{buyerOf(receipt)}</span>}
      {receipt.lottery && <span>{`${t('Lottery')} ${receipt.lottery}`}</span>}
      {receipt.error && <span className="truncate text-destructive-text">{receipt.error}</span>}
    </span>
  );
};

const ReceiptActions = ({ receipt, payment }: { receipt: Receipt; payment?: Payment }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const resend = useMutation(orpc.receipt.resend.mutationOptions(useAfterChange()));

  return (
    <ActionsMenu
      label={t('Receipt actions')}
      actions={[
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

/** The folio's eBarimt receipts, which core issues once a payment request is paid. */
export const FolioReceipts = ({ folio }: { folio: FolioDetail }) => {
  const { t } = useTranslation('pms');
  const receipts = useQuery(orpc.receipt.list.queryOptions({ input: { folioId: folio.id } }));

  if (!receipts.data?.length) return null;

  return (
    <section aria-label={t('eBarimt receipts')} className="flex flex-col gap-1">
      <h3 className="flex items-center gap-1.5 px-2 pt-2 text-xs font-medium text-muted-foreground">
        <IconReceipt className="size-3.5" />
        {t('eBarimt receipts')}
      </h3>
      <ul className="flex flex-col">
        {receipts.data.map((receipt) => (
          <LineRow
            key={receipt.id}
            muted={Boolean(receipt.inactiveAt)}
            name={receipt.kind === 'return' ? t('Return') : (receipt.billId ?? t('Receipt'))}
            amount={<Money amount={receipt.totalAmount} currency={folio.currency} />}
            detail={<ReceiptDetail receipt={receipt} />}
            date={<DateTimeText value={receipt.createdAt} />}
            actions={
              <ReceiptActions
                receipt={receipt}
                payment={folio.payments.find((payment) => payment.invoiceId === receipt.invoiceId)}
              />
            }
          />
        ))}
      </ul>
    </section>
  );
};
