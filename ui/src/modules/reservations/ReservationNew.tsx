import { useMutation, useQuery } from '@tanstack/react-query';
import { Spinner, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { RowRange } from '~/components/DateRows.tsx';
import { PanelForm, RowInput } from '~/components/Panel.tsx';
import type { GuestPick } from '@/guests/GuestField.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { addDays } from '@pms/api/dates';
import { useAfterSave } from '~/lib/mutate.ts';
import { useHotelToday, useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { PropertyRow } from '@/rooms/Pickers.tsx';
import { BookingRows, useBookingOf } from './BookingForm.tsx';
import { type Choice, firstOffer, Offers, type Search } from './Offers.tsx';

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
  const people = { icon: FIELD_ICONS.occupancy, type: 'number', max: 50 };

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
      <RowInput
        {...people}
        label={t('Adults')}
        name="adults"
        min={1}
        required
        defaultValue={search.adults}
        onChange={(event) => onSearch({ ...search, adults: count(event.target.value, 1) })}
      />
      <RowInput
        {...people}
        label={t('Children')}
        name="children"
        min={0}
        defaultValue={search.children}
        onChange={(event) => onSearch({ ...search, children: count(event.target.value, 0) })}
      />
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
    choice: choice ?? firstOffer(availability.data, given(defaults.roomTypeId)),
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

export const ReservationNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const draft = useDraft(defaults);
  const bookingOf = useBookingOf();
  const [unchosen, setUnchosen] = useState(false);

  const create = useMutation(
    orpc.reservation.create.mutationOptions(useAfterSave((saved) => onCreated(saved.id))),
  );

  const { propertyId, choice, availability } = draft;

  const save = (form: FormData) => {
    setUnchosen(!choice || !propertyId);

    if (!choice || !propertyId) return;

    create.mutate({ propertyId, ...choice, ...draft.search, ...bookingOf(form, draft.guest) });
  };

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={create.isPending}
      error={
        create.error ??
        (unchosen && (!choice || !propertyId) ? { message: t('Choose a room and rate') } : null)
      }
      submit={t('Create reservation')}
      next={t(
        'reservation-next',
        'It opens next, with its folio. Check the guest in from Front Desk on arrival.',
      )}
    >
      <SearchRows
        propertyId={propertyId}
        search={draft.search}
        onProperty={draft.setProperty}
        onSearch={draft.setSearch}
      />
      {availability.isFetching && !availability.data && <Spinner />}
      <ErrorText error={availability.error} />
      {availability.data && (
        <Offers availability={availability.data} choice={choice} onChoose={draft.setChoice} />
      )}
      {propertyId && choice && (
        <BookingRows
          propertyId={propertyId}
          roomTypeId={choice.roomTypeId}
          roomId={given(defaults.roomId)}
          guest={draft.guest}
          onGuest={draft.setGuest}
        />
      )}
    </PanelForm>
  );
};
