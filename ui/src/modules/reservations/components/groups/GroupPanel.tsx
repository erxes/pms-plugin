import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { groupStageOf } from '@/reservations/utils/groupStage.ts';
import { DetailSection, Loaded } from '~/components/Panel.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { AddNote } from '~/components/RecordNotes.tsx';
import { Money } from '~/components/Cells.tsx';
import { RecordRow } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { shownStatus } from '@/reservations/utils/holdStatus.ts';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs, Outputs, ReservationDetail } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useHotelToday } from '~/lib/property.tsx';
import { useNow } from '~/lib/useNow.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { GroupDeposit } from './GroupDeposit.tsx';
import { GroupHoldForm, GroupStanding } from './GroupStanding.tsx';
import { GroupRoomingList } from './GroupRoomingList.tsx';
import { GroupStayForm } from './GroupStayForm.tsx';

const GroupMembers = ({ data }: { data: Outputs['reservation']['getGroup'] }) => {
  const { t } = useTranslation('pms');

  return (
    <ul className="divide-y">
      {data.rooms.map((room) => (
        <RecordRow
          key={room.id}
          contentType={RECORDS.reservation.type}
          contentId={room.id}
          name={`${room.roomNumber ?? t('Not assigned')} · ${room.roomTypeName} · ${room.guestName ?? t('No guest yet')}`}
          status={<StatusBadge status={shownStatus(room)} />}
          date={room.number}
        />
      ))}
      {data.masterFolio && (
        <RecordRow
          contentType={RECORDS.folio.type}
          contentId={data.masterFolio.id}
          name={`${t('Master folio')} · ${data.masterFolio.number}`}
          amount={
            <Money amount={data.masterFolio.totals.balance} currency={data.masterFolio.currency} />
          }
          status={<StatusBadge status={data.masterFolio.status} />}
        />
      )}
    </ul>
  );
};

const GroupBody = ({
  group,
  data,
  currency,
}: {
  group: Inputs['reservation']['getGroup'];
  data: Outputs['reservation']['getGroup'];
  currency: string;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const today = useHotelToday(group.propertyId);
  const [action, setAction] = useState<'rooming' | 'hold' | 'in' | 'out' | null>(null);
  const confirm = useMutation(orpc.reservation.confirmGroup.mutationOptions(useAfterChange()));

  const arriving = data.rooms.filter(
    (room) => room.status === 'pending' || room.status === 'confirmed',
  );

  const pending = arriving.some((room) => room.status === 'pending');
  const now = useNow();
  const stage = groupStageOf(data.rooms, now);
  const holdable = stage === 'inquiry' || stage === 'held' || stage === 'expired';

  const canArrive =
    arriving.length > 0 &&
    !pending &&
    arriving.every((room) => room.checkIn <= today && today < room.checkOut);

  const done = () => setAction(null);

  if (action === 'rooming') return <GroupRoomingList group={group} rooms={arriving} done={done} />;

  if (action === 'hold') return <GroupHoldForm group={group} rooms={data.rooms} done={done} />;

  if (action)
    return (
      <GroupStayForm
        group={group}
        data={data}
        currency={currency}
        arriving={action === 'in'}
        done={done}
      />
    );

  return (
    <>
      <GroupStanding propertyId={group.propertyId} stage={stage} rooms={data.rooms} />
      <GroupMembers data={data} />
      <div className="flex flex-wrap gap-2 py-2">
        {arriving.length > 0 && can('pms.reservation.manage') && (
          <Button size="sm" variant="secondary" onClick={() => setAction('rooming')}>
            {t('Edit rooming list')}
          </Button>
        )}
        {holdable && can('pms.reservation.manage') && (
          <Button size="sm" variant="secondary" onClick={() => setAction('hold')}>
            {t('group-hold-action', 'Hold until…')}
          </Button>
        )}
        {pending && can('pms.reservation.confirm') && (
          <Button
            size="sm"
            variant="secondary"
            disabled={confirm.isPending}
            onClick={() => confirm.mutate(group)}
          >
            {t('Confirm booking')}
          </Button>
        )}
        {canArrive && can('pms.stay.manage') && (
          <Button size="sm" variant="secondary" onClick={() => setAction('in')}>
            {t('Check in group')}
          </Button>
        )}
        {data.rooms.some((room) => room.status === 'checked_in') && can('pms.stay.manage') && (
          <Button size="sm" variant="secondary" onClick={() => setAction('out')}>
            {t('Check out group')}
          </Button>
        )}
      </div>
      {/* A shortage names each room type, night and count; it stays until staff try again. */}
      <ErrorText error={confirm.error} />
    </>
  );
};

export const GroupPanel = ({
  reservation,
  groupId,
}: {
  reservation: ReservationDetail;
  groupId: string;
}) => {
  const { t } = useTranslation('pms');
  const group = { propertyId: reservation.propertyId, groupId };
  const query = useQuery(orpc.reservation.getGroup.queryOptions({ input: group }));
  const { can } = useAccess();

  return (
    <>
      {/* The group's notes already show under Notes at the top of the panel; this only adds one. */}
      {can('pms.reservation.manage') && (
        <div className="flex min-w-0 flex-col gap-1 px-3 py-2">
          <AddNote
            subject={{ type: 'group', id: groupId }}
            propertyId={group.propertyId}
            label={t('Add group note')}
          />
          <p className="px-1 text-xs text-muted-foreground">
            {t('group-notes-hint', 'A group note shows in the Notes of every room in the group.')}
          </p>
        </div>
      )}
      <DetailSection title={t('Group deposit')} icon={FIELD_ICONS.amount}>
        <Loaded query={query}>{(data) => <GroupDeposit data={data} group={group} />}</Loaded>
      </DetailSection>
      <DetailSection title={t('Rooming list')} icon={FIELD_ICONS.guests}>
        <Loaded query={query}>
          {(data) => <GroupBody data={data} group={group} currency={reservation.currency} />}
        </Loaded>
      </DetailSection>
    </>
  );
};
