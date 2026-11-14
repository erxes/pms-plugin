import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { Section } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { Act, RowActions } from '../frontdesk/RowActions.tsx';
import { useAccess } from '../lib/access.tsx';
import type { FolioDetail } from '../lib/api.ts';
import { label } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { RecordSheet, RefundSheet, RemoveSheet, RequestSheet } from './PaymentSheets.tsx';
import type { Payment } from './types.ts';

type Open = { kind: 'record' | 'request' } | { kind: 'remove' | 'refund'; payment: Payment };

const PaymentActions = ({
  payment,
  editable,
  onOpen,
}: {
  payment: Payment;
  editable: boolean;
  onOpen: (open: Open) => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const refresh = useMutation(orpc.payment.refresh.mutationOptions(useAfterChange()));
  const manage = can('pms.payment.manage');
  const invoice = payment.method === 'invoice';
  const paid = payment.status === 'paid';

  return (
    <RowActions>
      {manage && editable && !invoice && paid && (
        <Act onClick={() => onOpen({ kind: 'remove', payment })}>{t('Remove')}</Act>
      )}
      {manage && invoice && paid && (
        <Act onClick={() => onOpen({ kind: 'refund', payment })}>{t('Refund')}</Act>
      )}
      {invoice && payment.status === 'pending' && (
        <Act disabled={refresh.isPending} onClick={() => refresh.mutate({ paymentId: payment.id })}>
          {t('Refresh')}
        </Act>
      )}
    </RowActions>
  );
};

const columnsOf = (
  currency: string,
  editable: boolean,
  onOpen: (open: Open) => void,
): Column<Payment>[] => [
  { header: 'Method', cell: (row) => label(row.method) },
  { header: 'Amount', cell: (row) => <Money amount={row.amount} currency={currency} /> },
  { header: 'Paid', cell: (row) => <Money amount={row.paidAmount} currency={currency} /> },
  { header: 'Refunded', cell: (row) => <Money amount={row.refundedAmount} currency={currency} /> },
  { header: 'Reference', cell: (row) => row.reference },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
  { header: 'Created', cell: (row) => <DateTimeText value={row.createdAt} /> },
  {
    header: 'Actions',
    cell: (row) => <PaymentActions payment={row} editable={editable} onOpen={onOpen} />,
  },
];

export const FolioPayments = ({ folio }: { folio: FolioDetail }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [open, setOpen] = useState<Open | null>(null);
  const editable = folio.status === 'open';
  const take = editable && can('pms.payment.manage');
  const close = () => setOpen(null);

  return (
    <Section
      title={t('Payments')}
      actions={
        take && (
          <>
            <Button variant="outline" onClick={() => setOpen({ kind: 'record' })}>
              {t('Record payment')}
            </Button>
            <Button variant="outline" onClick={() => setOpen({ kind: 'request' })}>
              {t('Request online payment')}
            </Button>
          </>
        )
      }
    >
      <DataList
        rows={folio.payments}
        rowKey={(row) => row.id}
        columns={columnsOf(folio.currency, editable, setOpen)}
        empty={t('No payments yet')}
      />
      <RecordSheet folio={folio} open={open?.kind === 'record'} onClose={close} />
      <RequestSheet folio={folio} open={open?.kind === 'request'} onClose={close} />
      <RemoveSheet payment={open?.kind === 'remove' ? open.payment : null} onClose={close} />
      <RefundSheet
        currency={folio.currency}
        payment={open?.kind === 'refund' ? open.payment : null}
        onClose={close}
      />
    </Section>
  );
};
