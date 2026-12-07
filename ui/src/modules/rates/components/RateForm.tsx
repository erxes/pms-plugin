import { useMutation } from '@tanstack/react-query';
import { toAmountInput } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowRange } from '~/components/DateRows.tsx';
import { PanelForm, RowInput, RowSelect } from '~/components/Panel.tsx';
import type { Rate, RoomType } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { WeekdaysRow } from '@/rates/components/WeekdaysRow.tsx';
import { fieldsOf } from '@/rates/utils/rateFields.ts';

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
    if (rate) return update.mutateAsync({ id: rate.id, ...fieldsOf(form, currency) });

    return create.mutateAsync({ ratePlanId, ...fieldsOf(form, currency) });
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
      <WeekdaysRow days={rate?.daysOfWeek} />
    </PanelForm>
  );
};
