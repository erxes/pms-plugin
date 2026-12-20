import { BalanceRow } from '@/folios/components/BalanceRow.tsx';
import { RecordPaymentForm, RequestPaymentForm } from '@/folios/components/PaymentForms.tsx';
import { usePrintFolio } from '@/folios/hooks/usePrintFolio.ts';
import type { FormProps } from '@/frontdesk/types/stayForm.ts';
import { IconCash, IconLink, IconPrinter } from '@tabler/icons-react';
import { Button, useOpenRecord, useRecordPanel } from 'erxes-ui';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailSection, RowSwitch } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { usePaymentMethods } from '~/lib/settings.ts';
import { RECORDS } from '~/lib/records.ts';

type Folio = FormProps['reservation']['folio'];

export type Payment = { kind: 'record' | 'request'; amount: number; folio: Folio };

/** A folio the departure settles, with what it owes now: null while early departure reprices it. */
export type Bill = { folio: Folio; due: number | null };

export const CheckOutPayment = ({ payment, done }: { payment: Payment; done: () => void }) => {
  const { t } = useTranslation('pms');
  const props = { folio: payment.folio, done, amountDue: payment.amount };

  return payment.kind === 'record' ? (
    <DetailSection title={t('Record payment')} icon={IconCash}>
      <RecordPaymentForm {...props} />
    </DetailSection>
  ) : (
    <DetailSection title={t('Request online payment')} icon={IconLink}>
      <RequestPaymentForm {...props} />
    </DetailSection>
  );
};

const BillRow = ({
  bill: { folio, due },
  busy,
  pay,
}: {
  bill: Bill;
  busy: boolean;
  pay: (payment: Payment) => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const methods = usePaymentMethods(folio.propertyId);
  const print = usePrintFolio();
  const owes = due !== null && due > 0;
  const payable = owes && folio.status === 'open' && can('pms.payment.manage');
  const printable = can('pms.folio.view');

  return (
    <>
      <BalanceRow
        balance={due ?? folio.totals.balance}
        currency={folio.currency}
        label={folio.name ?? (owes ? t('Balance due') : t('Current folio balance'))}
      />
      {(payable || printable) && (
        <div className="flex flex-wrap gap-1.5 px-2 py-1">
          {payable && methods.recorded.length > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => pay({ kind: 'record', amount: due, folio })}
            >
              <IconCash />
              {t('Record payment')}
            </Button>
          )}
          {payable && methods.online && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => pay({ kind: 'request', amount: due, folio })}
            >
              <IconLink />
              {t('Request online payment')}
            </Button>
          )}
          {printable && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={print.isPending}
              onClick={() => print.mutate(folio.id)}
            >
              <IconPrinter />
              {t('Print folio')}
            </Button>
          )}
        </div>
      )}
    </>
  );
};

/** The stay's folios with what each owes, a payment button on each that owes, and a refresh. */
export const CheckOutBill = ({
  bills,
  busy,
  pay,
  refresh,
}: {
  bills: Bill[];
  busy: boolean;
  pay: (payment: Payment) => void;
  refresh: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const panel = useRecordPanel();
  const balances = bills.map(({ folio, due }) => due ?? folio.totals.balance);

  return (
    <>
      {bills.map((bill) => (
        <BillRow key={bill.folio.id} bill={bill} busy={busy} pay={pay} />
      ))}
      <div className="flex flex-wrap gap-1.5 px-2 py-1">
        {can('pms.folio.view') && balances.some((balance) => balance !== 0) && (
          <Button type="button" variant="ghost" size="sm" onClick={() => panel?.setTab('folio')}>
            {t('Open the folio')}
          </Button>
        )}
        {balances.some((balance) => balance > 0) && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={refresh}>
            {t('Refresh')}
          </Button>
        )}
      </div>
    </>
  );
};

/** The group's master folio, when the departure found it owing: it settles in its own panel. */
export const MasterBill = ({
  id,
  balance,
  currency,
}: {
  id: string;
  balance: number;
  currency: string;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();

  return (
    <BalanceRow balance={balance} currency={currency} label={t('Master folio')}>
      {can('pms.folio.view') && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => open({ contentType: RECORDS.folio.type, contentId: id })}
        >
          {t('Open the folio')}
        </Button>
      )}
    </BalanceRow>
  );
};

/** The switch that checks out while money is still due, for members who may close folios. */
export const LeaveBalance = (
  props: Pick<ComponentProps<typeof RowSwitch>, 'checked' | 'onCheckedChange'>,
) => {
  const { t } = useTranslation('pms');

  return (
    <RowSwitch
      label={t('Leave balance')}
      hint={t('leave-balance-hint', 'Check out while the folio still has money due')}
      icon={FIELD_ICONS.amount}
      name="leaveBalance"
      {...props}
    />
  );
};
