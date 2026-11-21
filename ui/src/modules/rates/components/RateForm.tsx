import { useMutation } from '@tanstack/react-query';
import { Checkbox, PanelFormRow, toAmountInput } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowRange } from '~/components/DateRows.tsx';
import { PanelForm, RowInput, RowSelect } from '~/components/Panel.tsx';
import type { Rate, RoomType } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { WEEKDAYS } from '@/rates/constants/rateOptions.ts';
import { useWeekdayName } from '@/rates/hooks/useWeekdayName.ts';
import { fieldsOf } from '@/rates/utils/rateFields.ts';

const Weekdays = ({ rate }: { rate?: Rate }) => {
  const { t } = useTranslation('pms');
  const nameOf = useWeekdayName();

  return (
    <PanelFormRow
      label={t('Weekdays')}
      icon={FIELD_ICONS.date}
      hint={t('weekdays-hint', 'None: every day')}
    >
      <span className="flex flex-wrap gap-3 text-xs">
        {WEEKDAYS.map((day) => (
          <label key={day} className="flex items-center gap-1">
            <Checkbox
              name="daysOfWeek"
              value={String(day)}
              defaultChecked={rate?.daysOfWeek?.includes(day) ?? false}
            />
            {nameOf(day)}
          </label>
        ))}
      </span>
    </PanelFormRow>
  );
};

const money = { icon: FIELD_ICONS.amount, type: 'number', min: 0, step: 'any' };

export const RateForm = ({
  ratePlanId,
  rate,
  roomTypes,
  currency,
  done,
}: {
  ratePlanId: string;
  rate?: Rate;
  roomTypes: RoomType[];
  currency: string;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const after = useAfterChange(done);
  const create = useMutation(orpc.rate.create.mutationOptions(after));
  const update = useMutation(orpc.rate.update.mutationOptions(after));
  const { error, isPending } = rate ? update : create;
  const major = (amount = 0) => toAmountInput(amount, currency);

  const save = (form: FormData) => {
    if (rate) update.mutate({ id: rate.id, ...fieldsOf(form, currency) });
    else create.mutate({ ratePlanId, ...fieldsOf(form, currency) });
  };

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={isPending}
      error={error}
      submit={rate ? undefined : t('Add price')}
    >
      <RowSelect
        label={t('Room type')}
        icon={FIELD_ICONS.roomType}
        name="roomTypeId"
        required
        options={roomTypes.map((type) => type.id)}
        names={Object.fromEntries(roomTypes.map((type) => [type.id, type.name]))}
        defaultValue={rate?.roomTypeId ?? roomTypes[0]?.id}
      />
      <RowInput
        {...money}
        label={t('Per night')}
        unit={currency}
        name="amount"
        required
        defaultValue={rate ? major(rate.amount) : ''}
      />
      <RowInput
        {...money}
        label={t('Extra adult')}
        name="extraAdult"
        defaultValue={major(rate?.extraAdult)}
      />
      <RowInput
        {...money}
        label={t('Extra child')}
        name="extraChild"
        defaultValue={major(rate?.extraChild)}
      />
      <RowRange
        label={t('Dates')}
        icon={FIELD_ICONS.date}
        names={['dateFrom', 'dateTo']}
        hint={t('rate-dates-hint', 'Empty: every day')}
        defaultValue={{ from: rate?.dateFrom ?? '', to: rate?.dateTo ?? '' }}
      />
      <Weekdays rate={rate} />
    </PanelForm>
  );
};
