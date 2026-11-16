import { ORPCError } from '@orpc/client';
import { useMutation } from '@tanstack/react-query';
import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Money } from '../components/Cells.tsx';
import { PanelForm, RowInput, RowSwitch, RowTextarea } from '../components/Panel.tsx';
import { useAccess } from '../lib/access.tsx';
import type { ReservationDetail } from '../lib/api.ts';
import { FIELD_ICONS } from '../lib/fieldIcons.ts';
import { checked, text } from '../lib/form.ts';
import { addDays } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { RECORDS } from '../lib/records.ts';
import { orpc } from '../orpc.ts';
import { RoomSelect, roomOf } from '../rooms/Pickers.tsx';

interface FormProps {
  reservation: ReservationDetail;
  done: () => void;
}

const stayIdOf = (reservation: ReservationDetail) => reservation.stay?.id ?? '';

export const CheckInForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const checkIn = useMutation(orpc.stay.checkIn.mutationOptions(useAfterChange(done)));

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
      error={checkIn.error}
      submit={t('Check in')}
    >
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

const BalanceDue = z.object({
  code: z.literal('BALANCE_DUE'),
  balance: z.number(),
  folioId: z.string(),
});

const balanceDueOf = (error: unknown) =>
  error instanceof ORPCError ? (BalanceDue.safeParse(error.data).data ?? null) : null;

export const CheckOutForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const { onSuccess } = useAfterChange(done);
  const checkOut = useMutation(orpc.stay.checkOut.mutationOptions({ onSuccess }));
  const due = balanceDueOf(checkOut.error);
  const leave = due !== null && can('pms.folio.close');

  const save = (form: FormData) =>
    checkOut.mutate({
      id: stayIdOf(reservation),
      leaveBalance: leave && checked(form, 'leaveBalance'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={checkOut.isPending}
      error={due ? null : checkOut.error}
      submit={t('Check out')}
    >
      {due && (
        <div className="flex flex-col items-start gap-1 px-2 py-1 text-xs">
          <span>
            {t('Balance due')}: <Money amount={due.balance} currency={reservation.currency} />
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => open({ contentType: RECORDS.folio.type, contentId: due.folioId })}
          >
            {t('Open the folio')}
          </Button>
        </div>
      )}
      {leave && (
        <RowSwitch
          label={t('Check out with balance')}
          icon={FIELD_ICONS.amount}
          name="leaveBalance"
        />
      )}
    </PanelForm>
  );
};

export const MoveForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const move = useMutation(orpc.stay.move.mutationOptions(useAfterChange(done)));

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
  const extend = useMutation(orpc.stay.extend.mutationOptions(useAfterChange(done)));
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
      <RowInput
        label={t('New check-out date')}
        icon={FIELD_ICONS.date}
        name="checkOut"
        type="date"
        required
        min={earliest}
        defaultValue={earliest}
      />
    </PanelForm>
  );
};
