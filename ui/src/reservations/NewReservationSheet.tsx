import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSheet, SaveForm } from '../components/Forms.tsx';
import type { ActiveProperty } from '../components/Page.tsx';
import { int, text } from '../lib/form.ts';
import { isoDay } from '../lib/format.ts';
import { BookingForm } from './BookingForm.tsx';
import { type Choice, Offers, type Search } from './Offers.tsx';

const SearchForm = ({
  search,
  onSearch,
  onEdit,
}: {
  search: Search;
  onSearch: (next: Search) => void;
  onEdit: () => void;
}) => {
  const { t } = useTranslation('pms');

  const save = (form: FormData) =>
    onSearch({
      checkIn: text(form, 'checkIn'),
      checkOut: text(form, 'checkOut'),
      adults: Math.max(int(form, 'adults'), 1),
      children: Math.max(int(form, 'children'), 0),
    });

  return (
    <SaveForm save={save} error={null} pending={false} submit={t('Find rooms')}>
      <div className="grid grid-cols-2 gap-4" onChange={onEdit}>
        <FormInput
          label={t('Check-in')}
          name="checkIn"
          type="date"
          required
          min={isoDay()}
          defaultValue={search.checkIn}
        />
        <FormInput
          label={t('Check-out')}
          name="checkOut"
          type="date"
          required
          min={isoDay(1)}
          defaultValue={search.checkOut}
        />
        <FormInput
          label={t('Adults')}
          name="adults"
          type="number"
          min={1}
          max={50}
          required
          defaultValue={search.adults}
        />
        <FormInput
          label={t('Children')}
          name="children"
          type="number"
          min={0}
          max={50}
          defaultValue={search.children}
        />
      </div>
    </SaveForm>
  );
};

const NewReservation = ({
  property,
  onClose,
}: {
  property: ActiveProperty;
  onClose: () => void;
}) => {
  const [search, setSearch] = useState<Search | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);

  const find = (next: Search | null) => {
    setSearch(next);
    setChoice(null);
  };

  return (
    <div className="flex flex-col gap-6">
      <SearchForm
        search={search ?? { checkIn: isoDay(), checkOut: isoDay(1), adults: 1, children: 0 }}
        onSearch={find}
        onEdit={() => find(null)}
      />
      {search && (
        <Offers property={property} search={search} choice={choice} onChoose={setChoice} />
      )}
      {search && choice && (
        <BookingForm
          key={`${choice.roomTypeId}|${choice.ratePlanId}`}
          property={property}
          search={search}
          choice={choice}
          onClose={onClose}
        />
      )}
    </div>
  );
};

export const NewReservationSheet = ({
  property,
  open,
  onClose,
}: {
  property: ActiveProperty;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={open} onClose={onClose} title={t('New reservation')}>
      <NewReservation property={property} onClose={onClose} />
    </FormSheet>
  );
};
