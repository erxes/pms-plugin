import { addDays } from '@pms/api/dates';
import { useMutation } from '@tanstack/react-query';
import { Button, fromAmountInput, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GroupBilling } from './GroupBilling.tsx';
import { quotedCurrency } from './GroupDepositDraft.tsx';
import { GroupOrganizer, ORGANIZER } from './GroupOrganizer.tsx';
import { GroupRoomDraft } from './GroupRoomDraft.tsx';
import { GroupRoomSetup } from './GroupRoomSetup.tsx';
import { useHoldLabel } from './GroupStage.tsx';
import { GroupTotal } from './GroupTotal.tsx';
import { CompanyRow } from '@/reservations/components/CompanyRow.tsx';
import { useBilling } from '@/reservations/hooks/useBilling.ts';
import { type GroupLines, useGroupLines } from '@/reservations/hooks/useGroupLines.ts';
import { type GroupStageChoice, useGroupStage } from '@/reservations/hooks/useGroupStage.ts';
import { roomingGuestOf } from '@/reservations/utils/roomingGuest.ts';
import { given } from '@/reservations/utils/bookingDefaults.ts';
import { linePicksOf, lineRoomsOf, typesTakenElsewhere } from '@/reservations/utils/groupLines.ts';
import { useLostRoom } from '@/rooms/hooks/useLostRoom.ts';
import { pickedElsewhere } from '@/rooms/utils/roomChoices.ts';
import { roomOf } from '@/rooms/utils/roomOf.ts';
import { MAX_GROUP_ROOMS } from '@/reservations/utils/groupRoomPlan.ts';
import { type DayRange, RowRange } from '~/components/DateRows.tsx';
import { PanelForm, RowInput } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { int, optional, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { useHotelToday } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';

const lineOf = (form: FormData, prefix: string) => ({
  roomTypeId: text(form, `${prefix}roomTypeId`),
  ratePlanId: text(form, `${prefix}ratePlanId`),
  adults: int(form, `${prefix}adults`),
  children: int(form, `${prefix}children`),
  quantity: int(form, `${prefix}quantity`),
  roomId: roomOf(form, `${prefix}roomId`) ?? undefined,
});

const GroupBooker = ({
  companyId,
  customerId,
  today,
  dates,
  onDates,
}: {
  companyId: string | null;
  customerId?: string;
  today: string;
  dates: DayRange;
  onDates: (next: DayRange) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RowInput
        label={t('Group name')}
        icon={FIELD_ICONS.guests}
        name="groupName"
        maxLength={200}
        required
      />
      <RowRange
        label={t('Dates')}
        icon={FIELD_ICONS.date}
        names={['checkIn', 'checkOut']}
        required
        nights
        min={today}
        value={dates}
        onChange={onDates}
      />
      <GroupOrganizer customerId={customerId} />
      <CompanyRow initial={companyId} />
    </>
  );
};

const Lines = ({
  group,
  propertyId,
  dates,
}: {
  group: GroupLines;
  propertyId: string;
  dates: DayRange;
}) => {
  const { t } = useTranslation('pms');

  if (!group.lines.length)
    return <GroupRoomSetup propertyId={propertyId} dates={dates} onPlan={group.setPlan} />;

  return (
    <>
      {group.lines.map((line, index) => (
        <GroupRoomDraft
          key={line.id}
          line={line}
          index={index}
          rooms={lineRoomsOf(group.lines, group.quotes, line.id)}
          taken={typesTakenElsewhere(group.lines, group.quotes, line.id)}
          picked={pickedElsewhere(linePicksOf(group.lines, dates), line.id)}
          propertyId={propertyId}
          dates={dates}
          quote={group.quotes[line.id]}
          onQuote={group.quote}
          onChange={group.change}
          onRemove={group.lines.length > 1 ? () => group.remove(line.id) : undefined}
        />
      ))}
      {group.totals.rooms < MAX_GROUP_ROOMS && (
        <Button type="button" variant="secondary" size="sm" onClick={group.add}>
          {t('Add room type')}
        </Button>
      )}
    </>
  );
};

/** The save button says what it does: the stage staff picked. */
const useSubmitLabel = ({ stage, deadline }: GroupStageChoice) => {
  const { t } = useTranslation('pms');
  const hold = useHoldLabel(deadline);

  if (stage === 'inquiry') return t('Save inquiry');

  return stage === 'confirm' ? t('Confirm booking') : hold;
};

/** Why the group cannot be saved yet, or null. */
const useMissing = ({
  group,
  stage,
  deposit,
}: {
  group: GroupLines;
  stage: GroupStageChoice;
  /** A deposit is asked for before the rooms have a price to read it in. */
  deposit: boolean;
}) => {
  const { t } = useTranslation('pms');

  if (group.lines.some((line) => line.quantity < 1))
    return t('group-line-rooms-required', 'Enter how many rooms each room type books.');

  if (group.totals.rooms < 2)
    return t('group-rooms-required', 'Add at least two rooms to book a group.');

  // The deadline is read on the property's clock, so the form waits for it.
  if (stage.stage === 'hold' && !stage.ready)
    return t('group-hold-waiting', 'Wait for the property’s hold settings to hold the group.');

  // The amount is read in the rooms' currency, so the form waits for a price.
  return deposit
    ? t('group-deposit-unpriced', 'Wait for the room prices to ask for a deposit.')
    : null;
};

export const GroupNew = ({
  propertyId,
  defaults,
  onCreated,
  onCancel,
}: TRecordDraftProps & { propertyId: string }) => {
  const { can } = useAccess();
  const today = useHotelToday(propertyId);
  const mayConfirm = can('pms.reservation.confirm');

  const [dates, setDates] = useState(() => {
    const from = given(defaults.checkIn) ?? today;

    return { from, to: given(defaults.checkOut) ?? addDays(from, 1) };
  });

  const group = useGroupLines();
  const billing = useBilling();
  const stage = useGroupStage(propertyId, mayConfirm, dates.to);
  const submit = useSubmitLabel(stage);
  const [attempted, setAttempted] = useState(false);
  const [key] = useState(() => crypto.randomUUID());

  const create = useMutation(
    orpc.reservation.createGroup.mutationOptions({
      ...useAfterSave((saved: { reservationId: string }) => onCreated(saved.reservationId)),
      // The room another desk took leaves its line; the rest of the draft stays as typed.
      ...useLostRoom(group.release),
    }),
  );

  const currency = quotedCurrency(group.lines, group.quotes);
  const missing = useMissing({ group, stage, deposit: billing.deposit && !currency });

  const save = (form: FormData) => {
    const heldUntil = stage.stage === 'hold' ? stage.heldUntilAt(Date.now()) : undefined;

    if (missing || heldUntil === null) {
      setAttempted(true);

      return;
    }

    return create.mutateAsync({
      propertyId,
      organizer: roomingGuestOf(form, ORGANIZER) ?? undefined,
      groupName: text(form, 'groupName'),
      checkIn: dates.from,
      checkOut: dates.to,
      companyId: optional(form, 'companyId'),
      idempotencyKey: key,
      masterFolio: billing.master,
      depositRequired: billing.deposit
        ? fromAmountInput(text(form, 'depositRequired'), currency)
        : undefined,
      stage: stage.stage,
      heldUntil: heldUntil?.toISOString(),
      rooms: group.lines.map(({ id }) => lineOf(form, id)),
    });
  };

  return (
    <PanelForm
      save={save}
      pending={create.isPending}
      error={create.error ?? (attempted && missing ? { message: missing } : null)}
      onCancel={onCancel}
      submit={stage.stage === 'inquiry' ? undefined : submit}
      saveLabel={submit}
    >
      <GroupBooker
        companyId={given(defaults.companyId) ?? null}
        customerId={given(defaults.customerId)}
        today={today}
        dates={dates}
        onDates={setDates}
      />
      <Lines group={group} propertyId={propertyId} dates={dates} />
      <GroupBilling
        group={group}
        billing={billing}
        stage={stage}
        mayConfirm={mayConfirm}
        deadlineDays={{ from: today, to: dates.to }}
      />
      {group.lines.length > 0 && <GroupTotal group={group} dates={dates} />}
    </PanelForm>
  );
};
