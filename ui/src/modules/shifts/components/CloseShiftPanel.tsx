import { useMutation } from '@tanstack/react-query';
import { fromAmountInput, toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowAmount } from '~/components/AmountRow.tsx';
import { Money } from '~/components/Cells.tsx';
import { DetailRow, PanelForm, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';
import { text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { Shift } from '@/shifts/types.ts';

/** The counted cash less what the drawer should hold; null until a count is typed. */
const differenceOf = (shift: Shift, counted: string, currency: string) =>
  counted.trim() === '' ? null : fromAmountInput(counted, currency) - shift.expectedCash;

/** The difference as the member reads it: how much the drawer is short or over. */
export const Difference = ({ amount, currency }: { amount: number; currency: string }) => {
  const { t } = useTranslation('pms');

  if (amount === 0) return t('None');

  return (
    <span className={amount < 0 ? 'text-destructive-text' : undefined}>
      <Money amount={Math.abs(amount)} currency={currency} />{' '}
      {amount < 0 ? t('cash-short', 'short') : t('cash-over', 'over')}
    </span>
  );
};

/** A shift's takings by method, then the cash the drawer should hold at the close. */
export const ShiftTotals = ({ shift, currency }: { shift: Shift; currency: string }) => {
  const { t } = useTranslation('pms');
  const methodName = useLabel();

  return (
    <>
      <DetailRow label={t('Opening count')} icon={FIELD_ICONS.amount}>
        <Money amount={shift.openingCounted} currency={currency} />
      </DetailRow>
      {shift.totals.map((total) => (
        <DetailRow
          key={total.method}
          label={methodName(total.method)}
          icon={FIELD_ICONS.paymentMethod}
        >
          <Money amount={total.amount} currency={currency} />
        </DetailRow>
      ))}
      <DetailRow label={t('Expected cash')} icon={FIELD_ICONS.amount}>
        <Money amount={shift.expectedCash} currency={currency} />
      </DetailRow>
    </>
  );
};

/**
 * The close's rows: what the shift took, the count, its difference from the expected cash, the
 * reason a difference (or another member's shift) needs, and what stays in the drawer.
 */
export const CloseShiftFields = ({
  shift,
  currency,
  counted,
  onCounted,
  othersShift = false,
}: {
  shift: Shift;
  currency: string;
  counted: string;
  onCounted: (counted: string) => void;
  othersShift?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const difference = differenceOf(shift, counted, currency);
  const differs = difference !== null && difference !== 0;

  return (
    <>
      <ShiftTotals shift={shift} currency={currency} />
      <RowAmount
        label={t('Counted cash')}
        currency={currency}
        name="counted"
        required
        value={counted}
        onChange={(event) => onCounted(event.target.value)}
      />
      {difference !== null && (
        <DetailRow label={t('Difference')} icon={FIELD_ICONS.amount}>
          <Difference amount={difference} currency={currency} />
        </DetailRow>
      )}
      {(differs || othersShift) && (
        <RowTextarea
          label={t('Reason')}
          icon={FIELD_ICONS.note}
          name="reason"
          required
          rows={2}
          hint={
            differs
              ? t('close-reason-hint', 'Say why the count differs from the expected cash')
              : t('close-others-hint', 'Say why you close another member’s shift')
          }
        />
      )}
      <RowAmount
        label={t('Left in drawer')}
        currency={currency}
        name="leftInDrawer"
        required
        max={counted || undefined}
        defaultValue={toAmountInput(Math.min(shift.openingCounted, shift.expectedCash), currency)}
        hint={t(
          'left-in-drawer-hint',
          'The cash that stays for the next shift; the rest is taken out of the drawer',
        )}
      />
    </>
  );
};

/** Closes a shift: the member counts the drawer, explains a difference and leaves a float. */
export const CloseShiftForm = ({
  shift,
  currency,
  othersShift,
  done,
}: {
  shift: Shift;
  currency: string;
  othersShift: boolean;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const [counted, setCounted] = useState('');
  const close = useMutation(orpc.shift.close.mutationOptions(useAfterSave(done)));

  const save = (form: FormData) =>
    close.mutate({
      shiftId: shift.id,
      counted: fromAmountInput(counted, currency),
      leftInDrawer: fromAmountInput(text(form, 'leftInDrawer'), currency),
      reason: text(form, 'reason') || undefined,
    });

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={close.isPending}
      error={close.error}
      submit={t('Close shift')}
    >
      <CloseShiftFields
        shift={shift}
        currency={currency}
        counted={counted}
        onCounted={setCounted}
        othersShift={othersShift}
      />
    </PanelForm>
  );
};
