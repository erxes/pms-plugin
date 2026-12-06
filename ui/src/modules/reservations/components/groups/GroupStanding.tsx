import { TZDate } from '@date-fns/tz';
import { partsIn } from '@pms/api/dates';
import { useMutation } from '@tanstack/react-query';
import { useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HoldDeadline, HoldProblem, useHoldLabel } from './GroupStage.tsx';
import { groupTotalsOf } from '@/reservations/utils/groupLines.ts';
import { type GroupStageOf, liveRoomsOf } from '@/reservations/utils/groupStage.ts';
import { useHoldDeadline } from '@/reservations/hooks/useHoldDeadline.ts';
import { PanelForm } from '~/components/Panel.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { hotelDay } from '~/lib/format.ts';
import { useTimezone } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';

type Room = Outputs['reservation']['getGroup']['rooms'][number];

/** The earliest deadline the group's pending rooms are held until, or null. */
const deadlineOf = (rooms: Room[]) =>
  rooms.reduce<Date | null>(
    (earliest, room) =>
      room.status === 'pending' && room.heldUntil && (!earliest || room.heldUntil < earliest)
        ? room.heldUntil
        : earliest,
    null,
  );

/** The day a hold must end by: the earliest check-out of the group's pending rooms. */
const lastDayOf = (rooms: Room[]) =>
  rooms.reduce(
    (earliest, room) =>
      room.status === 'pending' && (!earliest || room.checkOut < earliest)
        ? room.checkOut
        : earliest,
    '',
  );

/** Where the group's booking stands, and its size: `20 rooms · 40 guests`. */
export const GroupStanding = ({
  propertyId,
  stage,
  rooms,
}: {
  propertyId: string;
  stage: GroupStageOf;
  rooms: Room[];
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const timezone = useTimezone(propertyId);
  const totals = groupTotalsOf(liveRoomsOf(rooms).map((room) => ({ ...room, quantity: 1 })));
  const at = deadlineOf(rooms);

  const deadline = at ? format.dateTime(timezone ? new TZDate(at.getTime(), timezone) : at) : '';

  const standing = {
    inquiry: t('group-stage-inquiry', 'Inquiry · rooms not reserved'),
    held: t('group-stage-held', 'Held until {{deadline}}', { deadline }),
    expired: t('group-stage-expired', 'Hold expired {{deadline}} · rooms released', { deadline }),
    confirmed: t('Confirmed'),
    mixed: null,
  }[stage];

  return (
    <p className="flex flex-col gap-0.5 py-2 text-sm">
      {standing && <span className="font-medium">{standing}</span>}
      <span className="text-muted-foreground">
        {t('group-size', '{{rooms}} rooms · {{guests}} guests', totals)}
      </span>
    </p>
  );
};

/** The group's current hold as shown on the property's clock, while it is still ahead; else null. */
const keptOf = (rooms: Room[], timezone: string) => {
  const held = deadlineOf(rooms);

  if (!held || held.getTime() <= Date.now()) return null;
  const { day, time } = partsIn(timezone, held);

  return `${day}T${time}`;
};

const HoldFields = ({
  group,
  rooms,
  timezone,
  done,
}: {
  group: Inputs['reservation']['getGroup'];
  rooms: Room[];
  timezone: string;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const checkOut = lastDayOf(rooms);
  const [kept] = useState(() => keptOf(rooms, timezone));
  const choice = useHoldDeadline(group.propertyId, checkOut, kept);
  const hold = useMutation(orpc.reservation.holdGroup.mutationOptions(useAfterSave(done)));
  const label = useHoldLabel(choice.deadline);

  if (!choice.ready)
    return (
      <p className="py-2 text-sm text-muted-foreground">
        {t('group-hold-waiting', 'Wait for the property’s hold settings to hold the group.')}
      </p>
    );

  const save = () => {
    const at = choice.heldUntilAt(Date.now());

    if (at) hold.mutate({ ...group, heldUntil: at.toISOString() });
  };

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={hold.isPending}
      error={hold.error}
      submit={label}
    >
      <HoldDeadline
        key={choice.proposed}
        deadline={choice.deadline}
        onChange={choice.setDeadline}
        days={{ from: hotelDay(timezone), to: checkOut }}
      />
      <HoldProblem problem={choice.problem} />
    </PanelForm>
  );
};

/** Holds the group's pending rooms until a deadline staff pick on the property's clock. */
export const GroupHoldForm = ({
  group,
  rooms,
  done,
}: {
  group: Inputs['reservation']['getGroup'];
  rooms: Room[];
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const timezone = useTimezone(group.propertyId);

  if (!timezone)
    return (
      <p className="py-2 text-sm text-muted-foreground">
        {t('group-hold-waiting', 'Wait for the property’s hold settings to hold the group.')}
      </p>
    );

  return <HoldFields group={group} rooms={rooms} timezone={timezone} done={done} />;
};
