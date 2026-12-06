import { TZDate } from '@date-fns/tz';
import { partsIn } from '@pms/api/dates';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HoldDeadline, HoldProblem, useHoldLabel } from './GroupStage.tsx';
import { requestedStart } from '@/services/utils/serviceOrder.ts';
import { groupTotalsOf } from '@/reservations/utils/groupLines.ts';
import type { GroupStageOf } from '@/reservations/utils/groupStage.ts';
import {
  type DeadlineProblem,
  deadlineProblem,
  proposedDeadline,
} from '@/reservations/utils/holdDeadline.ts';
import { PanelForm } from '~/components/Panel.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { hotelDay } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';

type Room = Outputs['reservation']['getGroup']['rooms'][number];

/** The property's time zone and hold time, once the property list has them. */
const useHoldSettings = (propertyId: string) => {
  const { data } = useQuery(orpc.property.list.queryOptions());
  const property = data?.items.find((candidate) => candidate.id === propertyId);

  return { timezone: property?.timezone, minutes: property?.policy.values.holdMinutes };
};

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
  const { timezone } = useHoldSettings(propertyId);
  const totals = groupTotalsOf(rooms.map((room) => ({ ...room, quantity: 1 })));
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

/** The deadline first shown: the group's current hold while it is ahead, else a new proposal. */
const startOf = (rooms: Room[], timezone: string, minutes: number) => {
  const now = Date.now();
  const held = deadlineOf(rooms);

  if (held && held.getTime() > now) {
    const { day, time } = partsIn(timezone, held);

    return `${day}T${time}`;
  }

  return proposedDeadline(now, minutes, timezone);
};

const HoldFields = ({
  group,
  rooms,
  timezone,
  minutes,
  done,
}: {
  group: Inputs['reservation']['getGroup'];
  rooms: Room[];
  timezone: string;
  minutes: number;
  done: () => void;
}) => {
  const [deadline, setDeadline] = useState(() => startOf(rooms, timezone, minutes));
  const [problem, setProblem] = useState<DeadlineProblem | null>(null);
  const hold = useMutation(orpc.reservation.holdGroup.mutationOptions(useAfterSave(done)));
  const checkOut = lastDayOf(rooms);
  const label = useHoldLabel(deadline);

  const save = () => {
    const now = Date.now();
    const at = requestedStart(deadline, timezone);
    const found = at ? deadlineProblem(deadline, { now, timezone, checkOut }) : 'outside';

    setProblem(found);

    if (!found && at) hold.mutate({ ...group, heldUntil: at.toISOString() });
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
        deadline={deadline}
        onChange={(value) => {
          setDeadline(value);
          setProblem(null);
        }}
        days={{ from: hotelDay(timezone), to: checkOut }}
      />
      <HoldProblem problem={problem} />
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
  const { timezone, minutes } = useHoldSettings(group.propertyId);

  if (!timezone || minutes === undefined)
    return (
      <p className="py-2 text-sm text-muted-foreground">
        {t('group-hold-waiting', 'Wait for the property’s hold settings to hold the group.')}
      </p>
    );

  return (
    <HoldFields group={group} rooms={rooms} timezone={timezone} minutes={minutes} done={done} />
  );
};
