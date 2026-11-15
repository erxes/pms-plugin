import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormSelect, FormSheet, FormSwitch, ReasonSheet, SaveForm } from '../components/Forms.tsx';
import { useAccess } from '../lib/access.tsx';
import type { ReservationDetail } from '../lib/api.ts';
import { checked, text } from '../lib/form.ts';
import { label } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

interface SheetProps {
  reservation: ReservationDetail;
  open: boolean;
  onClose: () => void;
}

const WaiveFee = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  return can('pms.reservation.price_override') ? (
    <FormSwitch label={t('Waive the fee')} name="waiveFee" />
  ) : null;
};

export const CancelSheet = ({ reservation, open, onClose }: SheetProps) => {
  const { t } = useTranslation('pms');
  const cancel = useMutation(orpc.reservation.cancel.mutationOptions(useAfterChange(onClose)));

  return (
    <ReasonSheet
      open={open}
      onClose={onClose}
      title={t('Cancel {{number}}', { number: reservation.number })}
      submit={t('Cancel reservation')}
      mutation={cancel}
      onSubmit={(reason, form) =>
        cancel.mutate({ id: reservation.id, reason, waiveFee: checked(form, 'waiveFee') })
      }
    >
      {reservation.status === 'confirmed' && (
        <p className="text-sm text-muted-foreground">
          {t('cancel-fee-hint', 'A cancellation fee may be charged by the cancellation policy.')}
        </p>
      )}
      <WaiveFee />
    </ReasonSheet>
  );
};

export const NoShowSheet = ({ reservation, open, onClose }: SheetProps) => {
  const { t } = useTranslation('pms');
  const noShow = useMutation(orpc.reservation.noShow.mutationOptions(useAfterChange(onClose)));

  return (
    <FormSheet open={open} onClose={onClose} title={t('Guest did not arrive')}>
      <SaveForm
        save={(form) => noShow.mutate({ id: reservation.id, waiveFee: checked(form, 'waiveFee') })}
        error={noShow.error}
        pending={noShow.isPending}
        submit={t('Mark no-show')}
      >
        <p className="text-sm text-muted-foreground">
          {t('no-show-hint', 'The room is released and the no-show fee goes on the folio.')}
        </p>
        <WaiveFee />
      </SaveForm>
    </FormSheet>
  );
};

const RoomForm = ({ reservation, onClose }: Omit<SheetProps, 'open'>) => {
  const { t } = useTranslation('pms');
  const assign = useMutation(orpc.reservation.assignRoom.mutationOptions(useAfterChange(onClose)));

  const rooms = useQuery(
    orpc.room.list.queryOptions({
      input: { propertyId: reservation.propertyId, roomTypeId: reservation.roomTypeId },
    }),
  );

  const items = rooms.data?.items ?? [];
  const names: Record<string, string> = {};

  for (const room of items) names[room.id] = `${room.number} · ${t(label(room.state))}`;

  if (rooms.isPending) return <p className="text-sm text-muted-foreground">{t('Loading…')}</p>;

  return (
    <SaveForm
      save={(form) => assign.mutate({ id: reservation.id, roomId: text(form, 'roomId') })}
      error={assign.error ?? rooms.error}
      pending={assign.isPending}
      submit={t('Assign room')}
    >
      <FormSelect
        label={t('Room')}
        name="roomId"
        required
        options={items.map((room) => room.id)}
        names={names}
        defaultValue={reservation.roomId ?? undefined}
      />
    </SaveForm>
  );
};

export const RoomSheet = ({ reservation, open, onClose }: SheetProps) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={open} onClose={onClose} title={t('Assign room')}>
      <RoomForm reservation={reservation} onClose={onClose} />
    </FormSheet>
  );
};
