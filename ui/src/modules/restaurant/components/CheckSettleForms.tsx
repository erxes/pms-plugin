import { useMutation } from '@tanstack/react-query';
import { fromAmountInput, Input, toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApprovalNeeded, useAttempt } from '@/approvals/components/ApprovalNeeded.tsx';
import { RowAmount } from '~/components/AmountRow.tsx';
import { Money } from '~/components/Cells.tsx';
import { PanelForm, RowInput, RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { optionalInt, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { CheckRecord } from '@/restaurant/types.ts';

const KINDS = ['percent', 'amount', 'none'] as const;

type Kind = (typeof KINDS)[number];

const isKind = (value: string): value is Kind => KINDS.some((kind) => kind === value);

/** A percent or an amount off the check's lines before tax, with why; None takes it off. */
export const DiscountForm = ({ check, done }: { check: CheckRecord; done: () => void }) => {
  const { t } = useTranslation('pms');
  const discount = useMutation(orpc.check.discount.mutationOptions(useAfterSave(done)));
  const [kind, setKind] = useState<Kind>(check.discountKind ?? 'percent');
  const { attempt, tried } = useAttempt();

  const save = (form: FormData) => {
    if (kind === 'none') {
      return discount.mutateAsync({ id: check.id, kind: null });
    }

    const value =
      kind === 'percent'
        ? (optionalInt(form, 'percent') ?? 0)
        : fromAmountInput(text(form, 'amount'), check.currency);

    const reason = text(form, 'reason');

    tried({ type: 'check.discount', checkId: check.id, kind, value }, reason);

    return discount.mutateAsync({ id: check.id, kind, value, reason });
  };

  return (
    <PanelForm save={save} onCancel={done} pending={discount.isPending} error={discount.error}>
      <RowSelect
        label={t('Discount')}
        icon={FIELD_ICONS.amount}
        name="kind"
        options={KINDS}
        names={{ percent: t('Percent'), amount: t('Amount'), none: t('No discount') }}
        defaultValue={kind}
        onChange={(value) => setKind(isKind(value) ? value : 'percent')}
      />
      {kind === 'percent' && (
        <RowInput
          label={t('Percent')}
          icon={FIELD_ICONS.amount}
          name="percent"
          type="number"
          min={1}
          max={100}
          unit="%"
          required
          defaultValue={check.discountKind === 'percent' ? check.discountValue : undefined}
        />
      )}
      {kind === 'amount' && (
        <RowAmount
          label={t('Amount')}
          currency={check.currency}
          range="positive"
          name="amount"
          required
          max={toAmountInput(check.subtotal, check.currency)}
          defaultValue={
            check.discountKind === 'amount'
              ? toAmountInput(check.discountValue, check.currency)
              : undefined
          }
        />
      )}
      {kind !== 'none' && (
        <RowInput
          label={t('Reason')}
          icon={FIELD_ICONS.note}
          name="reason"
          maxLength={200}
          defaultValue={check.discountReason}
          placeholder={t('Such as a regular guest')}
        />
      )}
      <ApprovalNeeded
        error={discount.error}
        attempt={attempt}
        propertyId={check.propertyId}
        done={done}
      />
    </PanelForm>
  );
};

/** Lines, or part of them, to a check of their own at the same table. */
export const SplitForm = ({
  check,
  done,
  onSplit,
}: {
  check: CheckRecord;
  done: () => void;
  onSplit?: (checkId: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const [moving, setMoving] = useState<Record<string, number>>({});

  const split = useMutation(
    orpc.check.split.mutationOptions(
      useAfterSave((made) => {
        onSplit?.(made.id);
        done();
      }),
    ),
  );

  const lines = Object.entries(moving)
    .filter(([, quantity]) => quantity > 0)
    .map(([id, quantity]) => ({ id, quantity }));

  return (
    <PanelForm
      save={() => {
        if (lines.length) split.mutate({ id: check.id, lines });
      }}
      onCancel={done}
      pending={split.isPending}
      error={split.error}
      submit={t('Split onto a new check')}
    >
      <p className="px-1 pb-2 text-sm text-muted-foreground">
        {t('split-hint', 'Pick how many of each go to a new check at the same table.')}
      </p>
      <ul className="flex flex-col divide-y">
        {check.lines.map((line) => (
          <li key={line.id} className="flex items-center gap-3 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <span className="font-medium wrap-anywhere">{line.name}</span>
              <span className="block text-muted-foreground">
                {line.quantity} × <Money amount={line.unitPrice} currency={check.currency} />
              </span>
            </span>
            <label className="flex items-center gap-2">
              <span className="sr-only">{t('How many of {{name}}', { name: line.name })}</span>
              <Input
                type="number"
                min={0}
                max={line.quantity}
                value={moving[line.id] ?? 0}
                className="h-9 w-16"
                onChange={(event) =>
                  setMoving((now) => ({
                    ...now,
                    [line.id]: Math.min(Math.max(Number(event.target.value), 0), line.quantity),
                  }))
                }
              />
            </label>
          </li>
        ))}
      </ul>
    </PanelForm>
  );
};
