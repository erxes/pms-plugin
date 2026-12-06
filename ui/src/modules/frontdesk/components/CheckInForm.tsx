import { CHECK_IN_NOTE_MAX } from '@pms/api/note-limits';
import { IconAlertTriangle } from '@tabler/icons-react';
import { hashKey, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, useRecordPanel } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PanelForm, RowSelect, RowSwitch, RowTextarea } from '~/components/Panel.tsx';
import type { Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, text } from '~/lib/form.ts';
import { useLabel } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { useMissingDetails } from '@/frontdesk/hooks/useMissingDetails.ts';
import type { FormProps, Guest } from '@/frontdesk/types/stayForm.ts';
import { detailsMissing } from '@/frontdesk/utils/stayForm.ts';

const GuestDetailsWarning = ({ guest, missing }: { guest: Guest; missing: string[] }) => {
  const { t } = useTranslation('pms');
  const panel = useRecordPanel();

  return (
    <div className="flex flex-col items-start gap-1 px-2 py-1 text-xs">
      <span className="flex items-start gap-1.5">
        <IconAlertTriangle className="mt-px size-3.5 shrink-0 text-warning" />
        {t(
          'guest-details-missing',
          'Add {{name}}’s {{details}} first. PMS settings require it before check-in.',
          { name: guest.name || t('the guest'), details: missing.join(', ') },
        )}
      </span>
      <Button type="button" variant="ghost" size="sm" onClick={() => panel?.setTab('guests')}>
        {t('Open guests')}
      </Button>
    </div>
  );
};

const RoomChoice = ({
  reservation,
  candidates,
  loading,
  ready,
}: {
  reservation: FormProps['reservation'];
  candidates: Outputs['stay']['checkInRooms']['items'];
  loading: boolean;
  ready: boolean;
}) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const [room, setRoom] = useState<string>();
  const ids = candidates.map(({ id }) => id);

  const names = Object.fromEntries(
    candidates.map(({ id, number, state }) => [id, `${number} · ${label(state)}`]),
  );

  const unavailable = ready && reservation.roomId && !ids.includes(reservation.roomId);
  const selected = ids.find((id) => id === (room ?? reservation.roomId));

  return (
    <>
      {unavailable && reservation.roomNumber && (
        <p className="px-2 py-1 text-xs text-muted-foreground">
          {t('check-in-assigned-room-unavailable', 'Room {{number}} is unavailable for check-in.', {
            number: reservation.roomNumber,
          })}
        </p>
      )}
      <RowSelect
        key={`${reservation.roomId ?? ''}:${ids.join(',')}`}
        label={t('Room')}
        icon={FIELD_ICONS.room}
        name="roomId"
        required
        options={ids}
        names={names}
        defaultValue={selected}
        onChange={setRoom}
        placeholder={t('Choose a room')}
        loading={loading}
        hint={
          ready && !ids.length
            ? t(
                'check-in-no-eligible-rooms',
                'No room of the booked type is ready and free for this stay.',
              )
            : undefined
        }
      />
    </>
  );
};

export const CheckInForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const queryClient = useQueryClient();
  const options = orpc.stay.checkInRooms.queryOptions({ input: { reservationId: reservation.id } });
  const rooms = useQuery(options);

  const checkIn = useMutation(
    orpc.stay.checkIn.mutationOptions({
      onSuccess: () => {
        // The room picker only accepts confirmed reservations.
        const candidateRooms = hashKey(options.queryKey);

        void queryClient.invalidateQueries({
          queryKey: orpc.key(),
          predicate: (query) => query.queryHash !== candidateRooms,
        });
        done();
      },
      onError: async () => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: options.queryKey }),
          queryClient.invalidateQueries({
            queryKey: orpc.reservation.get.queryKey({ input: { id: reservation.id } }),
          }),
        ]);
      },
    }),
  );

  const guest = reservation.guests.find((linked) => linked.isPrimary);
  const missing = useMissingDetails(reservation.propertyId, guest);
  const candidates = rooms.isError ? [] : (rooms.data?.items ?? []);
  const error = missing.length && detailsMissing(checkIn.error) ? null : checkIn.error;

  const save = (form: FormData) => {
    const roomId = text(form, 'roomId');

    if (rooms.isFetching || !candidates.some(({ id }) => id === roomId)) return;

    checkIn.mutate({
      reservationId: reservation.id,
      roomId,
      idVerified: checked(form, 'idVerified'),
      notes: text(form, 'notes'),
    });
  };

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={checkIn.isPending || rooms.isFetching}
      error={rooms.error ?? error}
      submit={t('Check in')}
    >
      {missing.length > 0 && guest && <GuestDetailsWarning guest={guest} missing={missing} />}
      <RoomChoice
        reservation={reservation}
        candidates={candidates}
        loading={rooms.isPending}
        ready={rooms.isSuccess}
      />
      {!rooms.isPending && !candidates.length && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          disabled={rooms.isFetching}
          onClick={() => void rooms.refetch()}
        >
          {rooms.isError ? t('Retry') : t('Refresh')}
        </Button>
      )}
      <RowSwitch label={t('ID checked')} icon={FIELD_ICONS.document} name="idVerified" />
      <RowTextarea
        label={t('Notes')}
        icon={FIELD_ICONS.note}
        name="notes"
        rows={3}
        maxLength={CHECK_IN_NOTE_MAX}
      />
    </PanelForm>
  );
};
