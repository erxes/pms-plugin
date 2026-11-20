import { ORPCError } from '@orpc/client';
import { IconAlertTriangle } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, useRecordPanel } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Money } from '~/components/Cells.tsx';
import { RowDate } from '~/components/DateRows.tsx';
import { PanelForm, RowInput, RowSwitch, RowTextarea } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { ReservationDetail } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, text } from '~/lib/form.ts';
import { addDays } from '@pms/api/dates';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { useSettings } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { RoomSelect, roomOf } from '@/rooms/Pickers.tsx';
import { Hint, WaiveFee } from '@/reservations/Terms.tsx';
import { hotelDay } from '~/lib/format.ts';

interface FormProps {
  reservation: ReservationDetail;
  done: () => void;
}

const stayIdOf = (reservation: ReservationDetail) => reservation.stay?.id ?? '';

type Guest = ReservationDetail['guests'][number];

const useMissingDetails = (guest: Guest | undefined) => {
  const { t } = useTranslation('pms');
  const required = useSettings().data?.requiredGuestDetails ?? [];

  if (!guest) return [];

  const names = {
    phone: { name: t('phone'), given: Boolean(guest.phone?.trim()) },
    email: { name: t('email'), given: Boolean(guest.email?.trim()) },
    nationality: { name: t('nationality'), given: Boolean(guest.nationality.trim()) },
    document: {
      name: t('ID document'),
      given:
        guest.personalHidden || Boolean(guest.documentType.trim() && guest.documentNumber.trim()),
    },
  };

  return required.filter((detail) => !names[detail].given).map((detail) => names[detail].name);
};

const detailsMissing = (error: unknown) =>
  error instanceof ORPCError && error.code === 'GUEST_DETAILS_MISSING';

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

const BalanceDue = z.object({ balance: z.number(), folioId: z.string() });

const balanceDueOf = (error: unknown) =>
  error instanceof ORPCError && error.code === 'BALANCE_DUE'
    ? (BalanceDue.safeParse(error.data).data ?? null)
    : null;

export const CheckOutForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const panel = useRecordPanel();
  const { onSuccess } = useAfterChange(done);
  const checkOut = useMutation(orpc.stay.checkOut.mutationOptions({ onSuccess }));
  const settle = useSettings().data?.settleAtCheckOut ?? true;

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
      waiveFee: checked(form, 'waiveFee'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={checkOut.isPending}
      error={balanceDueOf(checkOut.error) ? null : checkOut.error}
      submit={t('Check out')}
    >
      {reservation.checkOut > hotelDay(undefined) && (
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
