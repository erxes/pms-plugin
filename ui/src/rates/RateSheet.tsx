import { useMutation } from '@tanstack/react-query';
import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect, FormSheet, SaveForm } from '../components/Forms.tsx';
import type { Rate, RoomType } from '../lib/api.ts';
import { optional, text } from '../lib/form.ts';
import { toMajor, toMinor } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

export const useWeekdayName = () => {
  const format = useFormat();

  return (day: number) => format.date(`2023-01-0${day + 1}T00:00:00`, 'EEE');
};

const daysOf = (form: FormData) => {
  const days = form
    .getAll('daysOfWeek')
    .map((value) => (typeof value === 'string' ? Number.parseInt(value, 10) : -1))
    .filter((day) => day >= 0 && day <= 6);

  return days.length && days.length < 7 ? days : null;
};

const fieldsOf = (form: FormData, currency: string) => ({
  roomTypeId: text(form, 'roomTypeId'),
  amount: toMinor(text(form, 'amount'), currency),
  extraAdult: toMinor(text(form, 'extraAdult'), currency),
  extraChild: toMinor(text(form, 'extraChild'), currency),
  dateFrom: optional(form, 'dateFrom'),
  dateTo: optional(form, 'dateTo'),
  daysOfWeek: daysOf(form),
});

const Weekdays = ({ rate }: { rate?: Rate }) => {
  const { t } = useTranslation('pms');
  const nameOf = useWeekdayName();

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium">{t('Days of the week (none: every day)')}</legend>
      <div className="flex flex-wrap gap-3">
        {WEEKDAYS.map((day) => (
          <label key={day} className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              name="daysOfWeek"
              value={day}
              defaultChecked={rate?.daysOfWeek?.includes(day) ?? false}
            />
            {nameOf(day)}
          </label>
        ))}
      </div>
    </fieldset>
  );
};

const Fields = ({
  rate,
  roomTypes,
  currency,
}: {
  rate?: Rate;
  roomTypes: RoomType[];
  currency: string;
}) => {
  const { t } = useTranslation('pms');
  const major = (amount = 0) => toMajor(amount, currency);

  return (
    <div className="grid grid-cols-2 gap-4">
      <FormSelect
        label={t('Room type')}
        name="roomTypeId"
        required
        options={roomTypes.map((type) => type.id)}
        names={Object.fromEntries(roomTypes.map((type) => [type.id, type.name]))}
        defaultValue={rate?.roomTypeId ?? roomTypes[0]?.id}
      />
      <MoneyInput
        label={t('Price per night ({{currency}})', { currency })}
        name="amount"
        required
        defaultValue={rate ? major(rate.amount) : ''}
      />
      <MoneyInput
        label={t('Extra adult')}
        name="extraAdult"
        defaultValue={major(rate?.extraAdult)}
      />
      <MoneyInput
        label={t('Extra child')}
        name="extraChild"
        defaultValue={major(rate?.extraChild)}
      />
      <FormInput
        label={t('From')}
        name="dateFrom"
        type="date"
        defaultValue={rate?.dateFrom ?? ''}
      />
      <FormInput label={t('Until')} name="dateTo" type="date" defaultValue={rate?.dateTo ?? ''} />
    </div>
  );
};

const MoneyInput = (props: {
  label: string;
  name: string;
  required?: boolean;
  defaultValue: number | string;
}) => <FormInput type="number" min={0} step="any" {...props} />;

export const RateSheet = ({
  ratePlanId,
  rate,
  roomTypes,
  currency,
  open,
  onClose,
}: {
  ratePlanId: string;
  rate?: Rate;
  roomTypes: RoomType[];
  currency: string;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const after = useAfterChange(onClose);
  const create = useMutation(orpc.rate.create.mutationOptions(after));
  const update = useMutation(orpc.rate.update.mutationOptions(after));
  const { error, isPending } = rate ? update : create;

  const save = (form: FormData) => {
    if (rate) update.mutate({ id: rate.id, ...fieldsOf(form, currency) });
    else create.mutate({ ratePlanId, ...fieldsOf(form, currency) });
  };

  return (
    <FormSheet open={open} onClose={onClose} title={rate ? t('Edit price') : t('New price')}>
      <SaveForm save={save} error={error} pending={isPending}>
        <Fields rate={rate} roomTypes={roomTypes} currency={currency} />
        <Weekdays rate={rate} />
      </SaveForm>
    </FormSheet>
  );
};
