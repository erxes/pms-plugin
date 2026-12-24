import {
  IconCash,
  IconMail,
  IconReceipt,
  IconReceiptRefund,
  IconRefresh,
  IconTrash,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import type { TRecordSlotProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { ActionsMenu } from '~/components/Actions.tsx';
import { DetailSection, Loaded } from '~/components/Panel.tsx';
import { RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { FolioDetail } from '~/lib/api.ts';
import { useLabel } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { useFolio } from '@/folios/hooks/useFolio.ts';
import { LineRow } from '~/components/LineRow.tsx';
import { EmailReceiptForm, FolioReceipts, ReceiptBuyerForm } from './FolioReceipts.tsx';
import { usePaymentReceipts } from '@/folios/hooks/usePaymentReceipt.ts';
import type { Receipt } from '@/folios/types/receipt.ts';
import type { ReceiptState } from '@/folios/utils/receiptStates.ts';
import { PaymentReceiptAction } from './PaymentReceipt.tsx';
import { RefundForm, RemovePaymentForm } from './PaymentReturns.tsx';
import type { Payment } from '@/folios/types/folio.ts';
import { TabBody } from '~/components/TabBody.tsx';

type Active =
  | { kind: 'remove' | 'refund' | 'buyer'; payment: Payment }
  | { kind: 'email'; receipt: Receipt };

const PaymentDetail = ({ payment, currency }: { payment: Payment; currency: string }) => {
  const { t } = useTranslation('pms');

  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <StatusBadge status={payment.status} />
      {payment.currency && payment.foreignAmount !== null && (
        <span className="shrink-0">
          <Money amount={payment.foreignAmount} currency={payment.currency} />
          {` · ${payment.rate ?? ''}`}
        </span>
      )}
      {payment.changeGiven > 0 && (
        <>
          <span>{t('Change given')}</span>
          <Money amount={payment.changeGiven} currency={currency} />
        </>
      )}
      {payment.paidAmount !== payment.amount && (
        <>
          <span>{t('Paid')}</span>
          <Money amount={payment.paidAmount} currency={currency} />
        </>
      )}
      {payment.refundedAmount > 0 && (
        <>
          <span>{t('Refunded')}</span>
          {payment.currency ? (
            <Money amount={payment.foreignRefunded} currency={payment.currency} />
          ) : (
            <Money amount={payment.refundedAmount} currency={currency} />
          )}
        </>
      )}
      {payment.reference && <span className="truncate">{payment.reference}</span>}
    </span>
  );
};

const PaymentActions = ({
  payment,
  receipt,
  editable,
  onOpen,
}: {
  payment: Payment;
  /** The receipt in force the row prints. */
  receipt?: Receipt;
  editable: boolean;
  onOpen: (active: Active) => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const refresh = useMutation(orpc.payment.refresh.mutationOptions(useAfterChange()));
  const manage = can('pms.payment.manage');
  const invoice = payment.method === 'invoice';
  const paid = payment.status === 'paid';

  return (
    <ActionsMenu
      label={t('Payment actions')}
      actions={[
        {
          label: t('Remove'),
          icon: IconTrash,
          destructive: true,
          hidden: !(manage && editable && !invoice && paid),
          onClick: () => onOpen({ kind: 'remove', payment }),
        },
        {
          label: t('Refund'),
          icon: IconReceiptRefund,
          hidden: !(manage && paid && (invoice || editable)),
          onClick: () => onOpen({ kind: 'refund', payment }),
        },
        {
          label: t('Receipt for'),
          icon: IconReceipt,
          hidden: !(manage && invoice && paid),
          onClick: () => onOpen({ kind: 'buyer', payment }),
        },
        {
          label: t('Send by email'),
          icon: IconMail,
          hidden: !(manage && receipt),
          onClick: () => receipt && onOpen({ kind: 'email', receipt }),
        },
        {
          label: t('Refresh'),
          icon: IconRefresh,
          hidden: !(manage && invoice && payment.status === 'pending') || refresh.isPending,
          onClick: () => refresh.mutate({ paymentId: payment.id }),
        },
      ]}
    />
  );
};

const ActiveForm = ({
  folio,
  active,
  done,
}: {
  folio: FolioDetail;
  active: Active;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');

  if (active.kind === 'email') {
    return (
      <DetailSection title={t('Email receipt')} icon={IconMail}>
        <EmailReceiptForm folio={folio} receipt={active.receipt} done={done} />
      </DetailSection>
    );
  }

  if (active.kind === 'buyer') {
    return (
      <DetailSection title={t('Receipt for')} icon={IconReceipt}>
        <ReceiptBuyerForm payment={active.payment} done={done} />
      </DetailSection>
    );
  }

  if (active.kind === 'remove') {
    return (
      <DetailSection title={t('Remove payment')} icon={IconTrash}>
        <RemovePaymentForm payment={active.payment} folio={folio} done={done} />
      </DetailSection>
    );
  }

  return (
    <DetailSection title={t('Refund')} icon={IconReceiptRefund}>
      <RefundForm payment={active.payment} folio={folio} done={done} />
    </DetailSection>
  );
};

/** The receipt a payment row prints, which its menu also emails. */
const printedBy = (state: ReceiptState, receipts: Receipt[] | undefined) =>
  state.kind === 'print' ? receipts?.find(({ id }) => id === state.receiptId) : undefined;

const Payments = ({ folio }: { folio: FolioDetail }) => {
  const { can } = useAccess();
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const [active, setActive] = useState<Active | null>(null);
  const { receipts, stateOf, onRows, resend } = usePaymentReceipts(folio);

  if (active) {
    return (
      <TabBody>
        <ActiveForm folio={folio} active={active} done={() => setActive(null)} />
      </TabBody>
    );
  }

  return (
    <TabBody>
      <RecordRows
        loading={false}
        error={null}
        empty={!folio.payments.length && t('No payments yet')}
        icon={IconCash}
        hint={t('no-payments-hint', 'Payments you record or request online show here.')}
      >
        {folio.payments.map((payment) => (
          <LineRow
            key={payment.id}
            name={valueName(payment.method)}
            amount={<Money amount={payment.amount} currency={folio.currency} />}
            detail={<PaymentDetail payment={payment} currency={folio.currency} />}
            date={<DateTimeText propertyId={folio.propertyId} value={payment.createdAt} />}
            footer={
              <PaymentReceiptAction
                payment={payment}
                state={stateOf(payment.id)}
                payments={folio.payments}
                stateOf={stateOf}
                onResent={resend}
                mayIssue={can('pms.payment.manage')}
              />
            }
            actions={
              <PaymentActions
                payment={payment}
                receipt={printedBy(stateOf(payment.id), receipts.data)}
                editable={folio.status === 'open'}
                onOpen={setActive}
              />
            }
          />
        ))}
      </RecordRows>
      <FolioReceipts
        folio={folio}
        onRows={onRows}
        onEmail={(receipt) => setActive({ kind: 'email', receipt })}
      />
    </TabBody>
  );
};

export const FolioPayments = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useFolio(contentId)}>{(folio) => <Payments folio={folio} />}</Loaded>
);
