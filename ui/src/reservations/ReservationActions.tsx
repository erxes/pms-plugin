import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAccess } from '../lib/access.tsx';
import type { ReservationDetail } from '../lib/api.ts';
import { isoDay } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { DetailsSheet, StaySheet } from './ModifySheets.tsx';
import { CancelSheet, NoShowSheet, RoomSheet } from './ReservationSheets.tsx';

type Open = 'stay' | 'details' | 'room' | 'cancel' | 'noShow' | null;

const useCommands = (reservation: ReservationDetail) => {
  const navigate = useNavigate();
  const after = useAfterChange();
  const confirm = useMutation(orpc.reservation.confirm.mutationOptions(after));
  const assign = useMutation(orpc.reservation.assignRoom.mutationOptions(after));

  const duplicate = useMutation(
    orpc.reservation.duplicate.mutationOptions({
      ...after,
      onSuccess: (created) => {
        after.onSuccess(created);
        void navigate(`/pms/reservations/${created.id}`);
      },
    }),
  );

  return {
    confirm: () => confirm.mutate({ id: reservation.id }),
    clearRoom: () => assign.mutate({ id: reservation.id, roomId: null }),
    duplicate: () => duplicate.mutate({ id: reservation.id }),
    pending: confirm.isPending || assign.isPending || duplicate.isPending,
  };
};

const useAllowed = (reservation: ReservationDetail) => {
  const { can } = useAccess();
  const open = reservation.status === 'pending' || reservation.status === 'confirmed';
  const manage = open && can('pms.reservation.manage');

  return {
    confirm: reservation.status === 'pending' && can('pms.reservation.confirm'),
    manage,
    clearRoom: manage && reservation.roomId !== null,
    cancel: open && can('pms.reservation.cancel'),
    noShow:
      reservation.status === 'confirmed' &&
      reservation.checkIn <= isoDay() &&
      can('pms.reservation.cancel'),
  };
};

const Sheets = ({
  reservation,
  open,
  onClose,
}: {
  reservation: ReservationDetail;
  open: Open;
  onClose: () => void;
}) => (
  <>
    <StaySheet reservation={reservation} open={open === 'stay'} onClose={onClose} />
    <DetailsSheet reservation={reservation} open={open === 'details'} onClose={onClose} />
    <RoomSheet reservation={reservation} open={open === 'room'} onClose={onClose} />
    <CancelSheet reservation={reservation} open={open === 'cancel'} onClose={onClose} />
    <NoShowSheet reservation={reservation} open={open === 'noShow'} onClose={onClose} />
  </>
);

export const ReservationActions = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const [open, setOpen] = useState<Open>(null);
  const run = useCommands(reservation);
  const allowed = useAllowed(reservation);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {allowed.confirm && (
        <Button disabled={run.pending} onClick={run.confirm}>
          {t('Confirm')}
        </Button>
      )}
      {allowed.manage && (
        <>
          <Button variant="outline" onClick={() => setOpen('stay')}>
            {t('Change stay')}
          </Button>
          <Button variant="outline" onClick={() => setOpen('details')}>
            {t('Edit details')}
          </Button>
          <Button variant="outline" onClick={() => setOpen('room')}>
            {reservation.roomId ? t('Change room') : t('Assign room')}
          </Button>
        </>
      )}
      {allowed.clearRoom && (
        <Button variant="outline" disabled={run.pending} onClick={run.clearRoom}>
          {t('Clear room')}
        </Button>
      )}
      {allowed.manage && (
        <Button variant="outline" disabled={run.pending} onClick={run.duplicate}>
          {t('Add a room to the group')}
        </Button>
      )}
      {allowed.noShow && (
        <Button variant="outline" onClick={() => setOpen('noShow')}>
          {t('No-show')}
        </Button>
      )}
      {allowed.cancel && (
        <Button variant="destructive" onClick={() => setOpen('cancel')}>
          {t('Cancel')}
        </Button>
      )}
      <Sheets reservation={reservation} open={open} onClose={() => setOpen(null)} />
    </div>
  );
};
