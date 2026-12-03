import { addDays } from '@pms/api/dates';
import { useMutation } from '@tanstack/react-query';
import { Button, PanelSection, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RoomingGuest } from './RoomingGuest.tsx';
import { GroupRate } from './GroupRate.tsx';
import { CompanyRow } from '@/reservations/components/CompanyRow.tsx';
import { roomingGuestOf } from '@/reservations/utils/roomingGuest.ts';
import { roomOf } from '@/rooms/utils/roomOf.ts';
import { given } from '@/reservations/utils/bookingDefaults.ts';
import { type DayRange, RowRange } from '~/components/DateRows.tsx';
import { PanelForm, RowInput, RowSwitch } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, int, optional, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { useHotelToday } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';

const allocationOf = (form: FormData, prefix: string) => ({
  roomTypeId: text(form, `${prefix}roomTypeId`),
  ratePlanId: text(form, `${prefix}ratePlanId`),
  roomId: roomOf(form, `${prefix}roomId`),
  guest: roomingGuestOf(form, prefix) ?? undefined,
  adults: int(form, `${prefix}adults`),
  children: int(form, `${prefix}children`),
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
  const { can } = useAccess();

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
      <RowSwitch
        label={t('Master folio')}
        hint={t(
          'group-master-hint',
          'Bill room nights to the group. Each guest keeps a personal folio for extras.',
        )}
        icon={FIELD_ICONS.folio}
        name="masterFolio"
      />
      {can('pms.reservation.confirm') && (
        <RowSwitch
          label={t('Confirm group')}
          name="confirm"
          icon={FIELD_ICONS.status}
          defaultChecked
        />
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

  const [rows, setRows] = useState(() => [crypto.randomUUID(), crypto.randomUUID()]);
  const [key] = useState(() => crypto.randomUUID());

  const create = useMutation(
    orpc.reservation.createGroup.mutationOptions(
      useAfterSave((saved) => onCreated(saved.reservationId)),
    ),
  );

  const save = (form: FormData) =>
    create.mutate({
      propertyId,
      customerId: given(defaults.customerId),
      groupName: text(form, 'groupName'),
      checkIn: dates.from,
      checkOut: dates.to,
      companyId: optional(form, 'companyId'),
      idempotencyKey: key,
      masterFolio: checked(form, 'masterFolio'),
      confirm: checked(form, 'confirm'),
      rooms: rows.map((row) => allocationOf(form, row)),
    });

  return (
    <PanelForm
      save={save}
      pending={create.isPending}
      error={create.error}
      onCancel={onCancel}
      submit={t('Book group')}
    >
      <GroupBooker
        companyId={given(defaults.companyId) ?? null}
        today={today}
        dates={dates}
        onDates={setDates}
      />
      {rows.map((id, index) => (
        <PanelSection
          key={id}
          nested
          title={t('group-room-number', 'Room {{number}}', { number: index + 1 })}
        >
          <GroupRate prefix={id} propertyId={propertyId} dates={dates} />
          <RoomingGuest prefix={id} />
          {rows.length > 2 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setRows(rows.filter((row) => row !== id))}
            >
              {t('Remove room')}
            </Button>
          )}
        </PanelSection>
      ))}
      {rows.length < 50 && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setRows([...rows, crypto.randomUUID()])}
        >
          {t('Add another room')}
        </Button>
      )}
    </PanelForm>
  );
};
