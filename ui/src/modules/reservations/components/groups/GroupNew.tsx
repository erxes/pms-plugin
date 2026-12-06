import { addDays, daysBetween } from '@pms/api/dates';
import { useMutation } from '@tanstack/react-query';
import { Button, fromAmountInput, PanelSection, type TRecordDraftProps, useFormat } from 'erxes-ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GroupDepositDraft, quotedCurrency } from './GroupDepositDraft.tsx';
import { type DraftRoom, GroupRoomDraft } from './GroupRoomDraft.tsx';
import { GroupRoomSetup } from './GroupRoomSetup.tsx';
import type { GroupQuote } from './GroupRate.tsx';
import { CompanyRow } from '@/reservations/components/CompanyRow.tsx';
import { roomingGuestOf } from '@/reservations/utils/roomingGuest.ts';
import { roomOf } from '@/rooms/utils/roomOf.ts';
import { given } from '@/reservations/utils/bookingDefaults.ts';
import { type RoomPlan, MAX_GROUP_ROOMS } from '@/reservations/utils/groupRoomPlan.ts';
import { type DayRange, RowRange } from '~/components/DateRows.tsx';
import { Money } from '~/components/Cells.tsx';
import { PanelForm, RowInput, RowSwitch } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, int, optional, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { useHotelToday } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';

/** The organizer is the booker the page was opened for, if any. */
const organizerOf = (customerId: string | undefined) => (customerId ? { customerId } : undefined);

const allocationOf = (form: FormData, prefix: string) => ({
  roomTypeId: text(form, `${prefix}roomTypeId`),
  ratePlanId: text(form, `${prefix}ratePlanId`),
  roomId: roomOf(form, `${prefix}roomId`),
  guest: roomingGuestOf(form, prefix) ?? undefined,
  adults: int(form, `${prefix}adults`),
  children: int(form, `${prefix}children`),
});

const draftRoom = (plan: RoomPlan): DraftRoom => ({
  ...plan,
  id: crypto.randomUUID(),
  children: 0,
});

const GroupBooker = ({
  companyId,
  today,
  dates,
  onDates,
}: {
  companyId: string | null;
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
      <CompanyRow initial={companyId} />
    </>
  );
};

const useBilling = () => {
  const [deposit, setDeposit] = useState(false);
  const [master, setMaster] = useState(false);

  // A deposit is paid to the master folio, so asking for one keeps it on; staff's own choice
  // comes back when the deposit is off again.
  return { deposit, setDeposit, master: deposit || master, setMaster };
};

const Billing = ({
  group,
  billing,
}: {
  group: ReturnType<typeof useGroupRooms>;
  billing: ReturnType<typeof useBilling>;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  return (
    <PanelSection nested title={t('group-booking-billing', 'Billing and confirmation')}>
      <RowSwitch
        label={t('Master folio')}
        hint={t(
          'group-master-hint',
          'Bill room nights to the group. Each guest keeps a personal folio for extras.',
        )}
        icon={FIELD_ICONS.folio}
        checked={billing.master}
        disabled={billing.deposit}
        onCheckedChange={billing.setMaster}
      />
      <RowSwitch
        label={t('Require group deposit')}
        hint={t(
          'group-deposit-folio-hint',
          'The deposit is paid to the master folio, which also takes the room nights at check-in.',
        )}
        icon={FIELD_ICONS.amount}
        checked={billing.deposit}
        onCheckedChange={billing.setDeposit}
      />
      {billing.deposit && <GroupDepositDraft rooms={group.rooms} quotes={group.quotes} />}
      {can('pms.reservation.confirm') && (
        <RowSwitch
          label={t('Confirm group')}
          name="confirm"
          icon={FIELD_ICONS.status}
          defaultChecked
        />
      )}
    </PanelSection>
  );
};

const GroupTotal = ({
  rooms,
  dates,
  quotes,
}: {
  rooms: DraftRoom[];
  dates: DayRange;
  quotes: Record<string, GroupQuote | undefined>;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const lines = rooms.map(({ id }) => quotes[id]);
  const currency = lines[0]?.currency;
  const guests = rooms.reduce((sum, room) => sum + room.adults + room.children, 0);

  const total =
    currency && lines.every((line) => line?.currency === currency)
      ? lines.reduce((sum, line) => sum + (line?.amount ?? 0), 0)
      : null;

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm">
      <span>
        {t('group-booking-totals', '{{guests}} guests · {{rooms}} rooms · {{nights}} nights', {
          guests: format.number(guests),
          rooms: format.number(rooms.length),
          nights: format.number(Math.max(0, daysBetween(dates.from, dates.to))),
        })}
      </span>
      <span className="font-semibold">
        {t('Total')}{' '}
        {currency && total !== null ? <Money amount={total} currency={currency} /> : '—'}
      </span>
    </div>
  );
};

const useGroupRooms = () => {
  const [rooms, setRooms] = useState<DraftRoom[]>([]);
  const [quotes, setQuotes] = useState<Record<string, GroupQuote | undefined>>({});

  const quote = useCallback(
    (id: string, next?: GroupQuote) => setQuotes((now) => ({ ...now, [id]: next })),
    [],
  );

  return {
    rooms,
    quotes,
    quote,
    setPlan: (plan: RoomPlan[]) => setRooms(plan.map(draftRoom)),
    add: () => setRooms((current) => [...current, draftRoom({ adults: 1 })]),
    remove: (id: string) => setRooms((current) => current.filter((room) => room.id !== id)),
    occupancy: (id: string, adults: number, children: number) =>
      setRooms((current) =>
        current.map((room) => (room.id === id ? { ...room, adults, children } : room)),
      ),
  };
};

const Rooms = ({
  group,
  propertyId,
  dates,
}: {
  group: ReturnType<typeof useGroupRooms>;
  propertyId: string;
  dates: DayRange;
}) => {
  const { t } = useTranslation('pms');

  if (!group.rooms.length)
    return <GroupRoomSetup propertyId={propertyId} dates={dates} onPlan={group.setPlan} />;

  return (
    <>
      {group.rooms.map((room, index) => (
        <GroupRoomDraft
          key={room.id}
          room={room}
          index={index}
          propertyId={propertyId}
          dates={dates}
          quote={group.quotes[room.id]}
          onQuote={group.quote}
          onOccupancy={group.occupancy}
          onRemove={group.rooms.length > 2 ? () => group.remove(room.id) : undefined}
        />
      ))}
      {group.rooms.length < MAX_GROUP_ROOMS && (
        <Button type="button" variant="secondary" size="sm" onClick={group.add}>
          {t('Add another room')}
        </Button>
      )}
    </>
  );
};

export const GroupNew = ({
  propertyId,
  defaults,
  onCreated,
  onCancel,
}: TRecordDraftProps & { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const today = useHotelToday(propertyId);

  const [dates, setDates] = useState(() => {
    const from = given(defaults.checkIn) ?? today;

    return { from, to: given(defaults.checkOut) ?? addDays(from, 1) };
  });

  const group = useGroupRooms();
  const billing = useBilling();
  const [attempted, setAttempted] = useState(false);
  const [key] = useState(() => crypto.randomUUID());

  const create = useMutation(
    orpc.reservation.createGroup.mutationOptions(
      useAfterSave((saved) => onCreated(saved.reservationId)),
    ),
  );

  const currency = quotedCurrency(group.rooms, group.quotes);

  const missing = !group.rooms.length
    ? t('group-rooms-required', 'Add at least two rooms to book a group.')
    : billing.deposit && !currency
      ? // The amount is read in the rooms' currency, so the form waits for a price.
        t('group-deposit-unpriced', 'Wait for the room prices to ask for a deposit.')
      : null;

  const save = (form: FormData) => {
    if (missing) {
      setAttempted(true);

      return;
    }

    create.mutate({
      propertyId,
      organizer: organizerOf(given(defaults.customerId)),
      groupName: text(form, 'groupName'),
      checkIn: dates.from,
      checkOut: dates.to,
      companyId: optional(form, 'companyId'),
      idempotencyKey: key,
      masterFolio: billing.master,
      depositRequired: billing.deposit
        ? fromAmountInput(text(form, 'depositRequired'), currency)
        : undefined,
      stage: checked(form, 'confirm') ? 'confirm' : 'inquiry',
      rooms: group.rooms.map(({ id }) => allocationOf(form, id)),
    });
  };

  return (
    <PanelForm
      save={save}
      pending={create.isPending}
      error={create.error ?? (attempted && missing ? { message: missing } : null)}
      onCancel={onCancel}
      submit={t('Book group')}
    >
      <GroupBooker
        companyId={given(defaults.companyId) ?? null}
        today={today}
        dates={dates}
        onDates={setDates}
      />
      <Rooms group={group} propertyId={propertyId} dates={dates} />
      <Billing group={group} billing={billing} />
      {group.rooms.length > 0 && (
        <GroupTotal rooms={group.rooms} dates={dates} quotes={group.quotes} />
      )}
    </PanelForm>
  );
};
