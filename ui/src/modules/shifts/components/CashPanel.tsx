import { useMutation } from '@tanstack/react-query';
import { fromAmountInput } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowAmount } from '~/components/AmountRow.tsx';
import { PanelForm, RowSelect, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { pick, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { Shift } from '@/shifts/types.ts';

const DIRECTIONS = ['in', 'out'] as const;

/** Puts cash into the drawer or takes it out, such as change brought in or a safe drop. */
export const CashForm = ({
  shift,
  currency,
  done,
}: {
  shift: Shift;
  currency: string;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const move = useMutation(orpc.shift.cash.mutationOptions(useAfterSave(done)));

  const save = (form: FormData) =>
    move.mutate({
      shiftId: shift.id,
      direction: pick(DIRECTIONS, text(form, 'direction'), 'in'),
      amount: fromAmountInput(text(form, 'amount'), currency),
      note: text(form, 'note'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={move.isPending}
      error={move.error}
      submit={t('Save')}
    >
      <RowSelect
        label={t('Direction')}
        icon={FIELD_ICONS.type}
        name="direction"
        options={DIRECTIONS}
        names={{ in: t('Cash in'), out: t('Cash out') }}
        defaultValue="in"
        required
      />
      <RowAmount label={t('Amount')} currency={currency} name="amount" range="positive" required />
      <RowTextarea
        label={t('Note')}
        icon={FIELD_ICONS.note}
        name="note"
        required
        rows={2}
        hint={t('cash-note-hint', 'Say where the cash came from or went')}
      />
    </PanelForm>
  );
};
