import { todayIn } from '@pms/api/dates';
import { earlyDepartureDay } from '@pms/api/stay-dates';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PanelForm } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterSave } from '~/lib/mutate.ts';
import { useSettings } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import type { FormProps } from '@/frontdesk/types/stayForm.ts';
import { stayIdOf } from '@/frontdesk/utils/stayForm.ts';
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
  waiveFee,
  setWaiveFee,
}: {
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

  const { onSuccess } = useAfterSave(done);

  const settle = useSettings(reservation.propertyId).data?.settleAtCheckOut ?? true;
  const today = todayIn(reservation.propertyTimezone);
  const early = earlyDepartureDay(reservation, today) !== null;

  const departing = {
    id: stayIdOf(reservation),
    waiveFee: early && can('pms.reservation.price_override') && waiveFee,
  };

  // What each folio owes once the guest leaves now: an early departure reprices the stay first.
  const quote = useQuery(orpc.stay.checkOutQuote.queryOptions({ input: departing }));

  const refresh = () => {
    void current.refetch({ cancelRefetch: false });
    void quote.refetch({ cancelRefetch: false });
  };

  const checkOut = useMutation(orpc.stay.checkOut.mutationOptions({ onSuccess, onError: refresh }));

  const { folio, folios } = reservation;

  const quoted = (folioId: string) =>
    quote.data?.bills.find((bill) => bill.folioId === folioId)?.balance;

  // Leaving on the booked day changes nothing, so a quote check-out refuses leaves the balance.
  const bills: Bill[] = folios.map((bill) => ({
    folio: bill,
    due: quoted(bill.id) ?? (early ? null : bill.totals.balance),
  }));

  const master = quote.data?.master ?? null;

  const owed =
    bills.reduce((sum, bill) => sum + owing(bill.due ?? bill.folio.totals.balance), 0) +
    owing(master?.balance ?? null);

  const leave = settle && owed > 0 && can('pms.folio.close');
  const busy = checkOut.isPending || current.isFetching || quote.isFetching;

  const finishPayment = () => {
    refresh();
    setPayment(null);
  };

  if (payment) return <CheckOutPayment payment={payment} done={finishPayment} />;

  const save = () => {
    if (busy) return;
    checkOut.mutate({ ...departing, leaveBalance: leave && leaveBalance });
  };

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={busy}
      error={checkOut.error ?? quote.error ?? current.error}
      submit={t('Check out')}
    >
      {early && <EarlyDeparture waiveFee={waiveFee} setWaiveFee={setWaiveFee} />}
      <BalanceDueNotice owed={owed} currency={folio.currency} settle={settle} />
      <CheckOutBill bills={bills} busy={busy} pay={setPayment} refresh={refresh} />
      {master && master.balance !== 0 && (
        <MasterBill id={master.folioId} balance={master.balance} currency={folio.currency} />
      )}
      {leave && <LeaveBalance checked={leaveBalance} onCheckedChange={setLeaveBalance} />}
    </PanelForm>
  );
};
