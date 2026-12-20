import { todayIn } from '@pms/api/dates';
import { earlyDepartureDay } from '@pms/api/stay-dates';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PanelForm } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterSave } from '~/lib/mutate.ts';
import { useSettings } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import type { FormProps } from '@/frontdesk/types/stayForm.ts';
import { balanceDueOf, stayIdOf } from '@/frontdesk/utils/stayForm.ts';
import { useReservation } from '@/reservations/hooks/useReservation.ts';
import { Hint, WaiveFee } from '@/reservations/components/Terms.tsx';
import { BalanceDueNotice } from './BalanceDueNotice.tsx';
import {
  type Bill,
  CheckOutBill,
  CheckOutPayment,
  LeaveBalance,
  MasterBill,
  type Payment,
} from './CheckOutBill.tsx';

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

/** What a folio still owes; nothing for one that is paid or overpaid. */
const owing = (amount: number | null) => Math.max(amount ?? 0, 0);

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
  const { folio, folios } = reservation;

  const quoteBasis = [today, reservation.checkOut]
    .concat(folios.map(({ totals }) => `${totals.charges}/${totals.paid}/${totals.refunded}`))
    .join(':');

  // Early departure reprices the stay, so what it owes is known once check-out quotes it.
  const quoted = balanceDueOf(checkOut.error);
  const fresh = quoted && quotedAt === quoteBasis ? quoted : null;

  const bills: Bill[] = folios.map((bill) => ({
    folio: bill,
    due: fresh?.folioId === bill.id ? fresh.balance : early ? null : bill.totals.balance,
  }));

  const master = quoted && !folios.some(({ id }) => id === quoted.folioId) ? quoted : null;

  const owed =
    bills.reduce((sum, bill) => sum + owing(bill.due ?? bill.folio.totals.balance), 0) +
    owing(master?.balance ?? null);

  const leave = settle && owed > 0 && can('pms.folio.close');
  const busy = checkOut.isPending || current.isFetching;
  const refresh = () => void current.refetch({ cancelRefetch: false });

  const finishPayment = () => {
    refresh();
    setPayment(null);
  };

  if (payment) return <CheckOutPayment payment={payment} done={finishPayment} />;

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
      error={checkOut.error ?? current.error}
      submit={t('Check out')}
    >
      {early && (
        <EarlyDeparture
          needsQuote={settle && bills.some(({ due }) => due === null)}
          waiveFee={waiveFee}
          setWaiveFee={(waive) => {
            setWaiveFee(waive);
            setQuotedAt(undefined);
          }}
        />
      )}
      <BalanceDueNotice owed={owed} currency={folio.currency} settle={settle} />
      <CheckOutBill bills={bills} busy={busy} pay={setPayment} refresh={refresh} />
      {master && (
        <MasterBill id={master.folioId} balance={master.balance} currency={folio.currency} />
      )}
      {leave && <LeaveBalance checked={leaveBalance} onCheckedChange={setLeaveBalance} />}
    </PanelForm>
  );
};
