import {
  IconArchive,
  IconArrowsExchange,
  IconBan,
  IconCalendarPlus,
  IconCheck,
  IconCopyPlus,
  IconDoorEnter,
  IconDoorExit,
  IconEdit,
  IconRestore,
  IconUserOff,
  IconX,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { type TRecordSlotProps, useConfirm, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ActionsMenu, type DetailAction, WithActions } from '~/components/Actions.tsx';
import { Loaded, PanelTitle } from '~/components/Panel.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import {
  CheckInForm,
  CheckOutForm,
  ExtendForm,
  MoveForm,
} from '@/frontdesk/components/StayForms.tsx';
import type { ReservationDetail as Reservation } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { ReservationFacts } from './ReservationFacts.tsx';
import { shownStatus } from '@/reservations/utils/holdStatus.ts';
import { CancelForm, DetailsForm, NoShowForm, RoomForm, StayForm } from './ReservationForms.tsx';
import { useAllowed, useReservation } from '@/reservations/hooks/useReservation.ts';
import { useRequestedReservationAction } from '@/reservations/hooks/useReservationAction.ts';
import { useConfirmLabels } from '~/lib/confirm.ts';

export const ReservationTitle = ({ contentId }: TRecordSlotProps) => {
  const reservation = useReservation(contentId);

  return (
    <PanelTitle
      loading={reservation.isPending}
      error={reservation.error}
      status={reservation.data && shownStatus(reservation.data)}
    >
      {reservation.data?.number}
    </PanelTitle>
  );
};

const HeaderMenu = ({ reservation }: { reservation: Reservation }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const { open } = useOpenRecord();
  const allowed = useAllowed(reservation);
  const after = useAfterChange();
  const confirmIt = useMutation(orpc.reservation.confirm.mutationOptions(after));
  const assign = useMutation(orpc.reservation.assignRoom.mutationOptions(after));
  const archive = useMutation(orpc.reservation.archive.mutationOptions(after));
  const restore = useMutation(orpc.reservation.restore.mutationOptions(after));

  const duplicate = useMutation(
    orpc.reservation.duplicate.mutationOptions({
      ...after,
      onSuccess: (created) => {
        after.onSuccess(created);
        open({ contentType: RECORDS.reservation.type, contentId: created.id });
      },
    }),
  );

  const id = reservation.id;

  return (
    <ActionsMenu
      label={t('Reservation actions')}
      actions={[
        {
          label: t('Confirm'),
          icon: IconCheck,
          hidden: !allowed.confirm,
          onClick: () => confirmIt.mutate({ id }),
        },
        {
          label: t('Clear room'),
          icon: IconX,
          hidden: !allowed.clearRoom,
          onClick: () =>
            void confirm({
              message: t('clear-room', 'Take room {{room}} off {{number}}?', {
                room: reservation.roomNumber ?? '',
                number: reservation.number,
              }),
              options: confirmLabels,
            }).then(() => assign.mutate({ id, roomId: null })),
        },
        {
          label: t('Add a room to the group'),
          icon: IconCopyPlus,
          hidden: !allowed.manage,
          onClick: () => duplicate.mutate({ id }),
        },
        {
          label: t('Archive'),
          icon: IconArchive,
          hidden: !allowed.archive,
          onClick: () =>
            void confirm({
              message: t(
                'archive-reservation',
                'Archive {{number}}? It leaves the lists, board and calendar; its folio and reports stay.',
                { number: reservation.number },
              ),
              options: confirmLabels,
            }).then(() => archive.mutate({ id })),
        },
        {
          label: t('Restore'),
          icon: IconRestore,
          hidden: !allowed.restore,
          onClick: () => restore.mutate({ id }),
        },
      ]}
    />
  );
};

export const ReservationActions = ({ contentId }: TRecordSlotProps) => {
  const reservation = useReservation(contentId);

  return reservation.data ? <HeaderMenu reservation={reservation.data} /> : null;
};

const useDetailActions = (reservation: Reservation): DetailAction[] => {
  const { t } = useTranslation('pms');
  const allowed = useAllowed(reservation);
  const props = { reservation };

  return [
    {
      key: 'checkIn',
      label: t('Check in'),
      icon: IconDoorEnter,
      hidden: !allowed.checkIn,
      form: (done) => <CheckInForm {...props} done={done} />,
    },
    {
      key: 'checkOut',
      label: t('Check out'),
      icon: IconDoorExit,
      hidden: !allowed.inHouse,
      form: (done) => <CheckOutForm {...props} done={done} />,
    },
    {
      key: 'move',
      label: t('Move room'),
      icon: IconArrowsExchange,
      hidden: !allowed.inHouse,
      form: (done) => <MoveForm {...props} done={done} />,
    },
    {
      key: 'extend',
      label: t('Extend stay'),
      icon: IconCalendarPlus,
      hidden: !allowed.inHouse,
      form: (done) => <ExtendForm {...props} done={done} />,
    },
    {
      key: 'stay',
      label: t('Change stay'),
      icon: FIELD_ICONS.date,
      hidden: !allowed.manage,
      form: (done) => <StayForm {...props} done={done} />,
    },
    {
      key: 'room',
      label: reservation.roomId ? t('Change room') : t('Assign room'),
      icon: FIELD_ICONS.room,
      hidden: !allowed.manage,
      form: (done) => <RoomForm {...props} done={done} />,
    },
    {
      key: 'details',
      label: t('Edit details'),
      icon: IconEdit,
      hidden: !allowed.manage,
      form: (done) => <DetailsForm {...props} done={done} />,
    },
    {
      key: 'noShow',
      destructive: true,
      label: t('No-show'),
      icon: IconUserOff,
      hidden: !allowed.noShow,
      form: (done) => <NoShowForm {...props} done={done} />,
    },
    {
      key: 'cancel',
      destructive: true,
      label: t('Cancel'),
      icon: IconBan,
      hidden: !allowed.cancel,
      form: (done) => <CancelForm {...props} done={done} />,
    },
  ];
};

const ReservationBody = ({ reservation }: { reservation: Reservation }) => {
  const actions = useDetailActions(reservation);
  const { action, clear } = useRequestedReservationAction(reservation.id);

  return (
    <WithActions
      actions={actions}
      top={
        <RecordNotes
          subject={{ type: 'reservation', id: reservation.id }}
          propertyId={reservation.propertyId}
        />
      }
      openAction={action}
      onActionClosed={clear}
    >
      <ReservationFacts reservation={reservation} />
    </WithActions>
  );
};

export const ReservationDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useReservation(contentId)}>
    {(reservation) => <ReservationBody key={reservation.id} reservation={reservation} />}
  </Loaded>
);
