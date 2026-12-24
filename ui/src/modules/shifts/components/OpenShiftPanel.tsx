import { useMutation, useQuery } from '@tanstack/react-query';
import { fromAmountInput, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowAmount } from '~/components/AmountRow.tsx';
import { Money } from '~/components/Cells.tsx';
import { DetailRow, PanelForm, RowSelect, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { stringOf, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { usePropertyAtOpen, usePropertyCurrency } from '~/lib/property.tsx';
import { useTillSettings } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { Difference } from '@/shifts/components/CloseShiftPanel.tsx';
import {
  countedOf,
  ForeignCountRows,
  openingForeign,
  type Typed,
} from '@/shifts/components/ForeignCountRows.tsx';
import { anyDiffers, currenciesToCount } from '@/shifts/utils/foreignCounts.ts';

type Amount = { currency: string; amount: number };

type FreeDrawer = { id: string; name: string; expected: number; expectedForeign: Amount[] };

/** The drawer the member opens on: the one chosen, or the only free one. */
const chosenOf = (drawers: FreeDrawer[], drawerId: string | undefined) =>
  drawers.find((drawer) => drawer.id === drawerId) ??
  (drawers.length === 1 ? drawers[0] : undefined);

/**
 * The open's rows: a free drawer, what the last shift left in it, the count, its difference and,
 * when they differ, the reason.
 */
export const OpenShiftFields = ({
  drawers,
  loading = false,
  currency,
  drawerId,
  onDrawer,
  counted,
  onCounted,
  foreign,
  typed,
  onTyped,
}: {
  drawers: FreeDrawer[];
  loading?: boolean;
  currency: string;
  drawerId: string | undefined;
  onDrawer: (drawerId: string) => void;
  counted: string;
  onCounted: (counted: string) => void;
  /** The foreign currencies to count. */
  foreign: readonly string[];
  typed: Typed;
  onTyped: (typed: Typed) => void;
}) => {
  const { t } = useTranslation('pms');
  const only = drawers.length === 1 ? drawers[0] : undefined;
  const chosen = chosenOf(drawers, drawerId);
  const held = chosen?.expectedForeign ?? [];

  const difference =
    chosen && counted.trim() !== '' ? fromAmountInput(counted, currency) - chosen.expected : null;

  const differs = (difference !== null && difference !== 0) || anyDiffers(held, countedOf(typed));

  return (
    <>
      <RowSelect
        label={t('Cash drawer')}
        icon={FIELD_ICONS.name}
        name="drawerId"
        options={drawers.map((drawer) => drawer.id)}
        names={Object.fromEntries(drawers.map((drawer) => [drawer.id, drawer.name]))}
        defaultValue={only?.id}
        loading={loading}
        required
        onChange={onDrawer}
      />
      {chosen && (
        <DetailRow label={t('Expected cash')} icon={FIELD_ICONS.amount}>
          <Money amount={chosen.expected} currency={currency} />
        </DetailRow>
      )}
      <RowAmount
        label={t('Counted cash')}
        currency={currency}
        name="counted"
        required
        value={counted}
        onChange={(event) => onCounted(event.target.value)}
        hint={t('open-count-hint', 'Count the cash in the drawer before you take a payment')}
      />
      {difference !== null && (
        <DetailRow label={t('Difference')} icon={FIELD_ICONS.amount}>
          <Difference amount={difference} currency={currency} />
        </DetailRow>
      )}
      <ForeignCountRows currencies={foreign} held={held} typed={typed} onTyped={onTyped} />
      {differs && (
        <RowTextarea
          label={t('Reason')}
          icon={FIELD_ICONS.note}
          name="reason"
          required
          rows={2}
          hint={t(
            'open-reason-hint',
            'Say why the count differs from what the last shift left in the drawer',
          )}
        />
      )}
    </>
  );
};

/** Opens a shift on a free drawer of the property the panel was opened in. */
export const ShiftNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const { property } = usePropertyAtOpen();
  const propertyId = stringOf(defaults.propertyId) ?? property?.id ?? '';
  const currency = usePropertyCurrency(propertyId) ?? property?.currency ?? '';
  const [drawerId, setDrawerId] = useState<string>();
  const [counted, setCounted] = useState('');
  const [typed, setTyped] = useState<Typed>({});
  const taken = useTillSettings(propertyId || undefined).data?.cashCurrencies ?? [];

  const drawers = useQuery(
    orpc.drawer.list.queryOptions({ input: { propertyId }, enabled: propertyId !== '' }),
  );

  const free = (drawers.data?.items ?? []).filter((drawer) => drawer.active && !drawer.openShift);
  const foreign = currenciesToCount(taken, chosenOf(free, drawerId)?.expectedForeign ?? []);

  const open = useMutation(
    orpc.shift.open.mutationOptions(useAfterSave((shift) => onCreated(shift.id))),
  );

  const save = (form: FormData) =>
    open.mutate({
      propertyId,
      drawerId: text(form, 'drawerId'),
      counted: fromAmountInput(text(form, 'counted'), currency),
      foreign: openingForeign(foreign, typed),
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
      <OpenShiftFields
        drawers={free}
        loading={drawers.isPending}
        currency={currency}
        drawerId={drawerId}
        onDrawer={setDrawerId}
        counted={counted}
        onCounted={setCounted}
        foreign={foreign}
        typed={typed}
        onTyped={setTyped}
      />
    </PanelForm>
  );
};
