import { useMutation } from '@tanstack/react-query';
import { fromAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CashEntry, Drawer } from '@/drawer/types.ts';
import { RowAmount } from '~/components/AmountRow.tsx';
import { RowInput } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { useScopedProperty } from '~/lib/scopedProperty.ts';
import { orpc } from '~/orpc.ts';
import { DrawerForm, useDrawerChange } from './DrawerForm.tsx';

export const DrawerCashEntry = ({
  entry,
  drawer,
  work,
  done,
}: {
  entry: CashEntry;
  drawer: Drawer;
  work: boolean;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { id: propertyId, currency } = useScopedProperty();
  const [requestId] = useState(() => crypto.randomUUID());
  const after = useDrawerChange(done);
  const open = useMutation(orpc.drawer.open.mutationOptions(after));
  const move = useMutation(orpc.drawer.move.mutationOptions(after));
  const action = entry.kind === 'open' ? open : move;

  const available =
    work && (entry.kind === 'open' ? !drawer.shift : drawer.shift?.id === entry.shiftId);

  const labels = { open: t('Take shift'), add: t('Add cash'), remove: t('Remove cash') };

  const save = (form: FormData) => {
    const amount = fromAmountInput(text(form, 'amount'), currency);
    const input = { propertyId, requestId, amount };

    if (entry.kind === 'open') {
      open.mutate(input);

      return;
    }

    move.mutate({
      ...input,
      shiftId: entry.shiftId,
      kind: entry.kind,
      reason: text(form, 'reason'),
    });
  };

  return (
    <DrawerForm
      label={labels[entry.kind]}
      pending={action.isPending}
      available={available}
      error={action.error}
      save={save}
      done={done}
    >
      <RowAmount
        label={entry.kind === 'open' ? t('Opening cash') : t('Amount')}
        currency={currency}
        range={entry.kind === 'open' ? undefined : 'positive'}
        name="amount"
        required
      />
      {entry.kind !== 'open' && (
        <RowInput
          label={t('Reason')}
          name="reason"
          maxLength={200}
          required
          pattern=".*\S.*"
          icon={FIELD_ICONS.note}
        />
      )}
    </DrawerForm>
  );
};
