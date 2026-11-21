import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Input, Spinner, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { RowRange } from '~/components/DateRows.tsx';
import { PanelForm } from '~/components/Panel.tsx';
import type { GuestPick } from '@/guests/GuestField.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { addDays } from '@pms/api/dates';
import { useAfterSave } from '~/lib/mutate.ts';
import { useHotelToday, useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { PropertyRow } from '@/rooms/Pickers.tsx';
import { BookingRows, useBookingOf } from './BookingForm.tsx';
import {
  type Choice,
  firstOffer,
  isBookable,
  Offers,
  SelectedOffer,
  type Search,
} from './Offers.tsx';

const given = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

const count = (value: string, least: number) => Math.max(Number.parseInt(value, 10) || 0, least);

const SearchRows = ({
  propertyId,
  search,
  onProperty,
  onSearch,
}: {
  propertyId?: string;
  search: Search;
  onProperty: (id: string) => void;
  onSearch: (search: Search) => void;
}) => {
  const { t } = useTranslation('pms');
  const today = useHotelToday(propertyId);

  return (
    <>
      <PropertyRow value={propertyId} onChange={onProperty} />
      <RowRange
        label={t('Dates')}
        nights
        icon={FIELD_ICONS.date}
        names={['checkIn', 'checkOut']}
        required
        min={today}
        value={{ from: search.checkIn, to: search.checkOut }}
        onChange={({ from, to }) => onSearch({ ...search, checkIn: from, checkOut: to })}
      />
      <div className="grid grid-cols-2 gap-3 pt-1">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t('Adults')}
          <Input
            type="number"
            name="adults"
            min={1}
            max={50}
            required
            defaultValue={search.adults}
            onChange={(event) => onSearch({ ...search, adults: count(event.target.value, 1) })}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t('Children')}
          <Input
            type="number"
            name="children"
            min={0}
            max={50}
            defaultValue={search.children}
            onChange={(event) => onSearch({ ...search, children: count(event.target.value, 0) })}
          />
        </label>
      </div>
    </>
  );
};

const useDraft = (defaults: Record<string, unknown>) => {
  const customerId = given(defaults.customerId);
  const { property } = useProperty();
  const [chosenProperty, setProperty] = useState(given(defaults.propertyId));
  const propertyId = chosenProperty ?? property?.id;
  const today = useHotelToday(propertyId);
  const checkIn = given(defaults.checkIn) ?? today;

  const [search, setSearch] = useState<Search>({
    checkIn,
    checkOut: given(defaults.checkOut) ?? addDays(checkIn, 1),
    adults: 1,
    children: 0,
  });

  const [choice, setChoice] = useState<Choice | null>(null);
  const [guest, setGuest] = useState<GuestPick | undefined>(undefined);

  const booker = useQuery({
    ...orpc.guest.get.queryOptions({ input: { customerId: customerId ?? '' } }),
    enabled: customerId !== undefined,
  });

  const availability = useQuery({
    ...orpc.availability.search.queryOptions({
      input: { propertyId: propertyId ?? '', ...search },
    }),
    enabled: propertyId !== undefined && search.checkOut > search.checkIn,
  });

  const fallback: GuestPick = customerId
    ? { kind: 'existing', id: customerId, name: booker.data?.name ?? '' }
    : null;

  const reset = () => setChoice(null);

  return {
    propertyId,
    search,
    availability,
    choice: choice
      ? isBookable(availability.data, choice)
        ? choice
        : null
      : firstOffer(availability.data, given(defaults.roomTypeId)),
    guest: guest === undefined ? fallback : guest,
    setProperty: (id: string) => {
      setProperty(id);
      reset();
    },
    setSearch: (next: Search) => {
      setSearch(next);
      reset();
    },
    setChoice,
    setGuest,
  };
};

const StepHeading = ({ step }: { step: 'stay' | 'guest' }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="mb-2 flex items-baseline justify-between gap-2 border-b pb-2">
      <h3 className="text-sm font-semibold">
        {step === 'stay' ? t('Stay and rate') : t('Guest and room')}
      </h3>
      <span className="text-xs text-muted-foreground">
        {t('reservation-step', '{{step}} of 2', { step: step === 'stay' ? 1 : 2 })}
      </span>
    </div>
  );
};

type BookableStay = {
  propertyId: string;
  choice: Choice;
};

const calendarRoom = (defaults: Record<string, unknown>, stay: BookableStay, search: Search) => {
  const checkIn = given(defaults.checkIn);
  const checkOut = checkIn && (given(defaults.checkOut) ?? addDays(checkIn, 1));

  return stay.propertyId === defaults.propertyId &&
    stay.choice.roomTypeId === defaults.roomTypeId &&
    search.checkIn === checkIn &&
    search.checkOut === checkOut
    ? given(defaults.roomId)
    : undefined;
};

const GuestStep = ({
  stay,
  draft,
  hidden,
  roomId,
  change,
}: {
  stay: BookableStay;
  draft: ReturnType<typeof useDraft>;
  hidden: boolean;
  roomId?: string;
  change: () => void;
}) => {
  const { t } = useTranslation('pms');

  const back = (
    <Button type="button" variant="ghost" size="sm" onClick={change}>
      {t('reservation-edit-stay', 'Change stay')}
    </Button>
  );

  return (
    <fieldset className="min-w-0" hidden={hidden} disabled={hidden}>
      {draft.availability.data ? (
        <SelectedOffer
          availability={draft.availability.data}
          choice={stay.choice}
          search={draft.search}
          action={back}
        />
      ) : (
        back
      )}
      <BookingRows
        propertyId={stay.propertyId}
        roomTypeId={stay.choice.roomTypeId}
        roomId={roomId}
        stayDates={`${draft.search.checkIn}:${draft.search.checkOut}`}
        guest={draft.guest}
        onGuest={draft.setGuest}
      />
    </fieldset>
  );
};

export const ReservationNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const draft = useDraft(defaults);
  const bookingOf = useBookingOf();
  const [step, setStep] = useState<'stay' | 'guest'>('stay');
  const [booking, setBooking] = useState<BookableStay | null>(null);
  const [unchosen, setUnchosen] = useState(false);

  const create = useMutation(
    orpc.reservation.create.mutationOptions(useAfterSave((saved) => onCreated(saved.id))),
  );

  const { propertyId, choice, availability } = draft;
  const current = propertyId && choice && !availability.isError ? { propertyId, choice } : null;
  const selected = step === 'guest' ? booking : current;

  const save = (form: FormData) => {
    setUnchosen(!selected);

    if (!selected) return;

    if (step === 'stay') {
      setBooking(selected);
      setStep('guest');

      return;
    }

    create.mutate({
      propertyId: selected.propertyId,
      ...selected.choice,
      ...draft.search,
      ...bookingOf(form, draft.guest),
    });
  };

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={create.isPending}
      error={
        create.error ?? (unchosen && !selected ? { message: t('Choose a room and rate') } : null)
      }
      submit={step === 'stay' ? t('Continue') : t('Create reservation')}
    >
      <StepHeading step={step} />
      {step === 'stay' ? (
        <>
          <SearchRows
            propertyId={propertyId}
            search={draft.search}
            onProperty={draft.setProperty}
            onSearch={draft.setSearch}
          />
          {availability.isFetching && !availability.data && <Spinner />}
          <ErrorText error={availability.error} />
          {propertyId && draft.search.checkOut <= draft.search.checkIn && (
            <p className="text-xs text-muted-foreground">
              {t('reservation-date-order', 'Choose a departure date after arrival.')}
            </p>
          )}
          {availability.data && (
            <Offers availability={availability.data} choice={choice} onChoose={draft.setChoice} />
          )}
        </>
      ) : null}
      {booking && (
        <GuestStep
          stay={booking}
          draft={draft}
          hidden={step === 'stay'}
          roomId={calendarRoom(defaults, booking, draft.search)}
          change={() => setStep('stay')}
        />
      )}
    </PanelForm>
  );
};
