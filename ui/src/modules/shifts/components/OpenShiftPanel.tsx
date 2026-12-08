import { ORPCError } from '@orpc/client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { fromAmountInput, type TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowAmount } from '~/components/AmountRow.tsx';
import { PanelForm, RowSelect, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { stringOf, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { usePropertyAtOpen, usePropertyCurrency } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';

/**
 * Opens a shift: the member picks a free drawer and counts the cash in it. A count other than
 * what the last shift left is refused until a reason says why.
 */
export const ShiftNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const { property } = usePropertyAtOpen();
  const propertyId = stringOf(defaults.propertyId) ?? property?.id ?? '';
  const currency = usePropertyCurrency(propertyId) ?? property?.currency ?? '';

  const drawers = useQuery(
    orpc.drawer.list.queryOptions({ input: { propertyId }, enabled: propertyId !== '' }),
  );

  const free = (drawers.data?.items ?? []).filter((drawer) => drawer.active && !drawer.openShift);

  const open = useMutation(
    orpc.shift.open.mutationOptions(useAfterSave((shift) => onCreated(shift.id))),
  );

  const askReason = open.error instanceof ORPCError && open.error.code === 'REASON_REQUIRED';

  const save = (form: FormData) =>
    open.mutate({
      propertyId,
      drawerId: text(form, 'drawerId'),
      counted: fromAmountInput(text(form, 'counted'), currency),
      reason: text(form, 'reason') || undefined,
    });

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={open.isPending}
      error={open.error}
      submit={t('Open shift')}
    >
      <RowSelect
        label={t('Cash drawer')}
        icon={FIELD_ICONS.name}
        name="drawerId"
        options={free.map((drawer) => drawer.id)}
        names={Object.fromEntries(free.map((drawer) => [drawer.id, drawer.name]))}
        defaultValue={free.length === 1 ? free[0]?.id : undefined}
        loading={drawers.isPending}
        required
      />
      <RowAmount
        label={t('Counted cash')}
        currency={currency}
        name="counted"
        required
        hint={t('open-count-hint', 'Count the cash in the drawer before you take a payment')}
      />
      <RowTextarea
        label={t('Reason')}
        icon={FIELD_ICONS.note}
        name="reason"
        required={askReason}
        rows={2}
        hint={t(
          'open-reason-hint',
          'Needed when the count differs from what the last shift left in the drawer',
        )}
      />
    </PanelForm>
  );
};
