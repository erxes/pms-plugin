import { useMutation } from '@tanstack/react-query';
import { Button, fromAmountInput, toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CountEntry, Drawer } from '@/drawer/types.ts';
import { RowAmount } from '~/components/AmountRow.tsx';
import { Money } from '~/components/Cells.tsx';
import { DetailRow, RowInput, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { useScopedProperty } from '~/lib/scopedProperty.ts';
import { orpc } from '~/orpc.ts';
import { DrawerForm, useDrawerChange } from './DrawerForm.tsx';
import { Variance } from './ShiftFacts.tsx';

const CountAmounts = ({ expected, incoming }: { expected: number; incoming: boolean }) => {
  const { t } = useTranslation('pms');
  const { currency } = useScopedProperty();

  const [typed, setTyped] = useState(() =>
    incoming && expected >= 0 ? toAmountInput(expected, currency) : '',
  );

  const [reason, setReason] = useState('');
  const amount = typed ? fromAmountInput(typed, currency) : null;
  const difference = amount === null ? null : amount - expected;

  return (
    <>
      <DetailRow label={t('Expected cash')} icon={FIELD_ICONS.amount}>
        <Money amount={expected} currency={currency} />
      </DetailRow>
      <RowAmount
        label={incoming ? t('Cash received') : t('Counted cash')}
        currency={currency}
        name="amount"
        required
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      {difference !== null && (
        <DetailRow label={t('Cash difference')} icon={FIELD_ICONS.amount}>
          <Variance amount={difference} currency={currency} />
        </DetailRow>
      )}
      {Boolean(difference) && (
        <RowInput
          label={t('Reason for the difference')}
          icon={FIELD_ICONS.note}
          name="varianceReason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={200}
          required
          pattern=".*\S.*"
        />
      )}
    </>
  );
};

const ChangedBalance = ({ confirm }: { confirm: () => void }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="text-sm text-warning-text">
        {t(
          'drawer-recount',
          'Cash moved while you were counting. Check the cash against the updated balance.',
        )}
      </p>
      <Button type="button" size="sm" variant="outline" onClick={confirm}>
        {t('Confirm updated balance')}
      </Button>
    </div>
  );
};

export const DrawerCount = ({
  entry,
  drawer,
  done,
}: {
  entry: CountEntry;
  drawer: Drawer;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { id: propertyId, currency } = useScopedProperty();
  const incoming = entry.kind === 'accept';
  const live = drawer.shift?.id === entry.shift.id ? drawer.shift : null;
  const available = Boolean(live && (incoming ? drawer.canAccept : drawer.canSubmit));
  const shift = available && live ? live : entry.shift;
  const [revision, setRevision] = useState(entry.shift.revision);
  const changed = revision !== shift.revision;
  const after = useDrawerChange(done);
  const submit = useMutation(orpc.drawer.submit.mutationOptions(after));
  const accept = useMutation(orpc.drawer.accept.mutationOptions(after));
  const action = incoming ? accept : submit;

  const save = (form: FormData) => {
    const count = {
      propertyId,
      shiftId: entry.shift.id,
      revision,
      amount: fromAmountInput(text(form, 'amount'), currency),
      varianceReason: text(form, 'varianceReason'),
    };

    if (incoming) {
      accept.mutate(count);

      return;
    }

    submit.mutate({
      ...count,
      note: text(form, 'note'),
      overrideReason: text(form, 'overrideReason'),
    });
  };

  return (
    <DrawerForm
      label={incoming ? t('Take shift') : t('Hand over shift')}
      pending={action.isPending}
      error={action.error}
      available={available}
      blocked={changed}
      save={save}
      done={done}
    >
      <CountAmounts incoming={incoming} expected={shift.balance} />
      {entry.override && (
        <RowInput
          label={t('Reason for counting on behalf of the holder')}
          icon={FIELD_ICONS.member}
          name="overrideReason"
          maxLength={200}
          required
          pattern=".*\S.*"
        />
      )}
      {!incoming && (
        <RowTextarea
          label={t('Note for the next shift')}
          icon={FIELD_ICONS.note}
          name="note"
          maxLength={200}
        />
      )}
      {changed && (
        <ChangedBalance
          confirm={() => {
            setRevision(shift.revision);
            action.reset();
          }}
        />
      )}
    </DrawerForm>
  );
};
