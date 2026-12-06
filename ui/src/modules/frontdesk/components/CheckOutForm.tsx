import { BalanceRow } from '@/folios/components/BalanceRow.tsx';
import { todayIn } from '@pms/api/dates';
import { earlyDepartureDay } from '@pms/api/stay-dates';
import { IconCash, IconLink } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, useOpenRecord, useRecordPanel } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailSection, PanelForm, RowSwitch } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { usePaymentMethods, useSettings } from '~/lib/settings.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { RecordPaymentForm, RequestPaymentForm } from '@/folios/components/PaymentForms.tsx';
import type { FormProps } from '@/frontdesk/types/stayForm.ts';
import { balanceDueOf, stayIdOf } from '@/frontdesk/utils/stayForm.ts';
import { useReservation } from '@/reservations/hooks/useReservation.ts';
import { Hint, WaiveFee } from '@/reservations/components/Terms.tsx';

type Payment = { kind: 'record' | 'request'; amount: number };

type Folio = FormProps['reservation']['folio'];

const EarlyDeparture = ({
  needsQuote,
  waiveFee,
  setWaiveFee,
}: {
  needsQuote: boolean;
  waiveFee: boolean;
  setWaiveFee: (waive: boolean) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <Hint>
        {t(
          'early-departure-hint',
          'The guest leaves before the booked day. The nights not stayed come off the folio, and the cancellation policy may charge an early departure fee.',
        )}
      </Hint>
      {needsQuote && (
        <Hint>
          {t(
            'early-departure-balance-hint',
            'Early departure can change the amount due. Check out to continue with the adjusted balance.',
          )}
        </Hint>
      )}
      <WaiveFee checked={waiveFee} onCheckedChange={setWaiveFee} />
    </>
  );
};

const CheckOutPayment = ({
  folio,
  payment,
  done,
}: {
  folio: Folio;
  payment: Payment;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const props = { folio, done, amountDue: payment.amount };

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

const CheckOutBalance = ({
  folio,
  due,
  busy,
  pay,
  refresh,
}: {
  folio: Folio;
  due: number | null;
  busy: boolean;
  pay: (payment: Payment) => void;
  refresh: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const panel = useRecordPanel();
  const methods = usePaymentMethods(folio.propertyId);
  const payable = due !== null && due > 0 && folio.status === 'open' && can('pms.payment.manage');
  const balance = due ?? folio.totals.balance;

  return (
    <>
      <BalanceRow
        balance={balance}
        currency={folio.currency}
        label={due !== null && due > 0 ? t('Balance due') : t('Current folio balance')}
      />
      <div className="flex flex-wrap gap-1.5 px-2 py-1">
        {payable && methods.recorded.length > 0 && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => pay({ kind: 'record', amount: due })}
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
            onClick={() => pay({ kind: 'request', amount: due })}
          >
            <IconLink />
            {t('Request online payment')}
          </Button>
        )}
        {can('pms.folio.view') && balance !== 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={() => panel?.setTab('folio')}>
            {t('Open the folio')}
          </Button>
        )}
        {balance > 0 && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={refresh}>
            {t('Refresh')}
          </Button>
        )}
      </div>
    </>
  );
};

const MasterBill = ({ id }: { id: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();

  return (
    can('pms.folio.view') && (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => open({ contentType: RECORDS.folio.type, contentId: id })}
      >
        {t('Master folio')}
      </Button>
    )
  );
};

export const CheckOutForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const current = useReservation(reservation.id);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [waiveFee, setWaiveFee] = useState(false);
  const [leaveBalance, setLeaveBalance] = useState(false);
  const [quotedAt, setQuotedAt] = useState<string>();

  const { onSuccess } = useAfterSave(done);

  const checkOut = useMutation(
    orpc.stay.checkOut.mutationOptions({ onSuccess, onError: () => current.refetch() }),
  );

  const settle = useSettings(reservation.propertyId).data?.settleAtCheckOut ?? true;
  const today = todayIn(reservation.propertyTimezone);
  const early = earlyDepartureDay(reservation, today) !== null;

  const { folio } = reservation;
  const { balance, charges, paid, refunded } = folio.totals;
  const quoteBasis = `${today}:${reservation.checkOut}:${charges}:${paid}:${refunded}`;
  const quoted = balanceDueOf(checkOut.error);

  const due =
    quoted?.folioId === folio.id && quotedAt === quoteBasis
      ? quoted.balance
      : early
        ? null
        : balance;

  const otherDue = quoted && quoted.folioId !== folio.id ? quoted : null;
  const leave = settle && (otherDue?.balance ?? due ?? balance) > 0 && can('pms.folio.close');
  const busy = checkOut.isPending || current.isFetching;
  const refresh = () => void current.refetch({ cancelRefetch: false });

  const finishPayment = () => {
    refresh();
    setPayment(null);
  };

  if (payment) return <CheckOutPayment folio={folio} payment={payment} done={finishPayment} />;

  const save = () => {
    if (busy) return;
    setQuotedAt(quoteBasis);
    checkOut.mutate({
      id: stayIdOf(reservation),
      leaveBalance: leave && leaveBalance,
      waiveFee: early && can('pms.reservation.price_override') && waiveFee,
    });
  };

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={busy}
      error={(quoted && !otherDue ? null : checkOut.error) ?? current.error}
      submit={t('Check out')}
    >
      {early && (
        <EarlyDeparture
          needsQuote={settle && due === null}
          waiveFee={waiveFee}
          setWaiveFee={(waive) => {
            setWaiveFee(waive);
            setQuotedAt(undefined);
          }}
        />
      )}
      <CheckOutBalance folio={folio} due={due} busy={busy} pay={setPayment} refresh={refresh} />
      {otherDue && <MasterBill id={otherDue.folioId} />}
      {leave && (
        <RowSwitch
          label={t('Leave balance')}
          hint={t('leave-balance-hint', 'Check out while the folio still has money due')}
          icon={FIELD_ICONS.amount}
          name="leaveBalance"
          checked={leaveBalance}
          onCheckedChange={setLeaveBalance}
        />
      )}
    </PanelForm>
  );
};
