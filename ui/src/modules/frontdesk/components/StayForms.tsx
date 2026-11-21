import { IconAlertTriangle } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, useRecordPanel } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { RowDate } from '~/components/DateRows.tsx';
import { PanelForm, RowInput, RowSwitch, RowTextarea } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, text } from '~/lib/form.ts';
import { addDays, todayIn } from '@pms/api/dates';
import { earlyDepartureDay } from '@pms/api/stay-dates';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { useTimezone } from '~/lib/property.tsx';
import { useSettings } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { RoomSelect } from '@/rooms/components/RoomSelect.tsx';
import { roomOf } from '@/rooms/utils/roomOf.ts';
import { Hint, WaiveFee } from '@/reservations/components/Terms.tsx';
import type { FormProps } from '@/frontdesk/types/stayForm.ts';
import { useMissingDetails } from '@/frontdesk/hooks/useMissingDetails.ts';
import { stayIdOf, detailsMissing, balanceDueOf } from '@/frontdesk/utils/stayForm.ts';

export const CheckInForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const checkIn = useMutation(orpc.stay.checkIn.mutationOptions(useAfterSave(done)));
  const panel = useRecordPanel();
  const guest = reservation.guests.find((linked) => linked.isPrimary);
  const missing = useMissingDetails(guest);

  const save = (form: FormData) =>
    checkIn.mutate({
      reservationId: reservation.id,
      roomId: roomOf(form) ?? undefined,
      idVerified: checked(form, 'idVerified'),
      notes: text(form, 'notes'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={checkIn.isPending}
      error={missing.length && detailsMissing(checkIn.error) ? null : checkIn.error}
      submit={t('Check in')}
    >
      {missing.length > 0 && guest && (
        <div className="flex flex-col items-start gap-1 px-2 py-1 text-xs">
          <span className="flex items-start gap-1.5">
            <IconAlertTriangle className="mt-px size-3.5 shrink-0 text-warning" />
            {t(
              'guest-details-missing',
              'Add {{name}}’s {{details}} first. PMS settings require it before check-in.',
              {
                name: guest.name || t('the guest'),
                details: missing.join(', '),
              },
            )}
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={() => panel?.setTab('guests')}>
            {t('Open guests')}
          </Button>
        </div>
      )}
      {!reservation.roomId && (
        <RoomSelect
          label={t('Room')}
          propertyId={reservation.propertyId}
          roomTypeId={reservation.roomTypeId}
          readyOnly
        />
      )}
      <RowSwitch label={t('ID checked')} icon={FIELD_ICONS.document} name="idVerified" />
      <RowTextarea label={t('Notes')} icon={FIELD_ICONS.note} name="notes" rows={3} />
    </PanelForm>
  );
};

export const CheckOutForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const panel = useRecordPanel();
  const { onSuccess } = useAfterChange(done);
  const checkOut = useMutation(orpc.stay.checkOut.mutationOptions({ onSuccess }));
  const settle = useSettings().data?.settleAtCheckOut ?? true;
  const timezone = useTimezone(reservation.propertyId);
  const departure = timezone ? earlyDepartureDay(reservation, todayIn(timezone)) : null;

  // What is owed is known before the desk asks; the API's refusal covers a payment
  // that changed it since.
  const owed =
    settle && reservation.folio.totals.balance > 0 ? reservation.folio.totals.balance : null;

  const due = balanceDueOf(checkOut.error)?.balance ?? owed;
  const leave = due !== null && can('pms.folio.close');

  const save = (form: FormData) =>
    checkOut.mutate({
      id: stayIdOf(reservation),
      leaveBalance: leave && checked(form, 'leaveBalance'),
      waiveFee: departure !== null && checked(form, 'waiveFee'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={checkOut.isPending}
      error={balanceDueOf(checkOut.error) ? null : checkOut.error}
      submit={t('Check out')}
    >
      {departure !== null && (
        <>
          <Hint>
            {t(
              'early-departure-hint',
              'The guest leaves before the booked day. The nights not stayed come off the folio, and the cancellation policy may charge an early departure fee.',
            )}
          </Hint>
          <WaiveFee />
        </>
      )}
      {due && (
        <div className="flex flex-col items-start gap-1 px-2 py-1 text-xs">
          <span>
            {t('Balance due')}: <Money amount={due} currency={reservation.currency} />
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={() => panel?.setTab('folio')}>
            {t('Open the folio')}
          </Button>
        </div>
      )}
      {leave && (
        <RowSwitch
          label={t('Leave balance')}
          hint={t('leave-balance-hint', 'Check out while the folio still has money due')}
          icon={FIELD_ICONS.amount}
          name="leaveBalance"
        />
      )}
    </PanelForm>
  );
};

export const MoveForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const move = useMutation(orpc.stay.move.mutationOptions(useAfterSave(done)));

  const save = (form: FormData) =>
    move.mutate({
      id: stayIdOf(reservation),
      roomId: roomOf(form) ?? '',
      reason: text(form, 'reason'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={move.isPending}
      error={move.error}
      submit={t('Move')}
    >
      <RoomSelect
        label={t('New room')}
        propertyId={reservation.propertyId}
        exclude={reservation.roomId ?? undefined}
        readyOnly
      />
      <RowInput label={t('Reason')} icon={FIELD_ICONS.note} name="reason" />
    </PanelForm>
  );
};

export const ExtendForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const extend = useMutation(orpc.stay.extend.mutationOptions(useAfterSave(done)));
  const earliest = addDays(reservation.checkOut, 1);

  return (
    <PanelForm
      save={(form) =>
        extend.mutate({ id: stayIdOf(reservation), checkOut: text(form, 'checkOut') })
      }
      onCancel={done}
      pending={extend.isPending}
      error={extend.error}
      submit={t('Extend')}
    >
      <RowDate
        label={t('Check-out')}
        icon={FIELD_ICONS.date}
        name="checkOut"
        required
        min={earliest}
        defaultValue={earliest}
      />
    </PanelForm>
  );
};
