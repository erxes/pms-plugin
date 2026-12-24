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
import { useTillSettings } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import {
  closingForeign,
  countedOf,
  ForeignCountRows,
  type Typed,
} from '@/shifts/components/ForeignCountRows.tsx';
import type { Shift } from '@/shifts/types.ts';
import { anyDiffers, currenciesToCount } from '@/shifts/utils/foreignCounts.ts';

/** The foreign currencies a shift's close counts: those the property takes and those it holds. */
const useForeignToCount = (shift: Shift) =>
  currenciesToCount(
    useTillSettings(shift.propertyId).data?.cashCurrencies ?? [],
    shift.expectedForeign,
  );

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
          key={`${total.method}-${total.currency ?? currency}`}
          label={methodName(total.method)}
          icon={FIELD_ICONS.paymentMethod}
        >
          <Money amount={total.amount} currency={total.currency ?? currency} />
        </DetailRow>
      ))}
      <DetailRow label={t('Expected cash')} icon={FIELD_ICONS.amount}>
        <Money amount={shift.expectedCash} currency={currency} />
      </DetailRow>
      {shift.expectedForeign.map((expected) => (
        <DetailRow
          key={expected.currency}
          label={t('foreign-expected', 'Expected {{currency}}', { currency: expected.currency })}
          icon={FIELD_ICONS.amount}
        >
          <Money amount={expected.amount} currency={expected.currency} />
        </DetailRow>
      ))}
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
  foreign,
  typed,
  onTyped,
  othersShift = false,
}: {
  shift: Shift;
  currency: string;
  counted: string;
  onCounted: (counted: string) => void;
  /** The foreign currencies to count. */
  foreign: readonly string[];
  typed: Typed;
  onTyped: (typed: Typed) => void;
  othersShift?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const difference = differenceOf(shift, counted, currency);

  const differs =
    (difference !== null && difference !== 0) ||
    anyDiffers(shift.expectedForeign, countedOf(typed));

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
      <ForeignCountRows
        currencies={foreign}
        held={shift.expectedForeign}
        typed={typed}
        onTyped={onTyped}
        left={shift.foreignCounts.map((count) => ({
          currency: count.currency,
          amount: count.openingCounted,
        }))}
      />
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
  const [typed, setTyped] = useState<Typed>({});
  const foreign = useForeignToCount(shift);
  const close = useMutation(orpc.shift.close.mutationOptions(useAfterSave(done)));

  const save = (form: FormData) =>
    close.mutate({
      shiftId: shift.id,
      counted: fromAmountInput(counted, currency),
      leftInDrawer: fromAmountInput(text(form, 'leftInDrawer'), currency),
      foreign: closingForeign(foreign, typed, form),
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
        foreign={foreign}
        typed={typed}
        onTyped={setTyped}
        othersShift={othersShift}
      />
    </PanelForm>
  );
};
