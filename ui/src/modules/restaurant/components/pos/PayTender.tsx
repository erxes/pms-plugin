import { IconX } from '@tabler/icons-react';
import { amountStep, Button, fromAmountInput, Input } from 'erxes-ui';
import { useMoneyText } from '~/lib/money.ts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLabel } from '~/lib/format.ts';
import { cashSuggestions, typedAmount } from '@/restaurant/utils/cash.ts';

export type Method = 'cash' | 'card' | 'bank_transfer' | 'other' | 'invoice';

/** What the table handed over: `amount` goes to the bill, the rest of `given` is change. */
export interface Tender {
  id: string;
  method: Exclude<Method, 'invoice'>;
  amount: number;
  given: number;
}

export const MethodPicker = ({
  methods,
  chosen,
  onChoose,
}: {
  methods: Method[];
  chosen: Method;
  onChoose: (method: Method) => void;
}) => {
  const { t } = useTranslation('pms');
  const label = useLabel();

  return (
    <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      <legend className="sr-only">{t('Method')}</legend>
      {methods.map((method) => (
        <button
          key={method}
          type="button"
          aria-pressed={method === chosen}
          className="rounded-md border px-3 py-2 text-sm font-medium hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary-text"
          onClick={() => onChoose(method)}
        >
          {method === 'invoice' ? t('QR code') : label(method)}
        </button>
      ))}
    </fieldset>
  );
};

/** The amount handed over by one method: the rest by default, a note's worth at a tap for cash. */
export const TenderEntry = ({
  method,
  left,
  currency,
  onAdd,
}: {
  method: Exclude<Method, 'invoice'>;
  left: number;
  currency: string;
  onAdd: (tender: Tender) => void;
}) => {
  const { t } = useTranslation('pms');
  const money = useMoneyText();
  const [typed, setTyped] = useState(() => typedAmount(left, currency));
  const given = typed ? fromAmountInput(typed, currency) : 0;
  const tooMuch = method !== 'cash' && given > left;
  // A typed amount that isn't a positive number (empty, negative or not a number) adds nothing.
  const addable = given > 0 && !tooMuch;

  const add = (handed: number) => {
    onAdd({ id: crypto.randomUUID(), method, amount: Math.min(handed, left), given: handed });
    setTyped('');
  };

  const exact = Number(typedAmount(left, currency));
  const notes = method === 'cash' ? cashSuggestions(exact) : [];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <label className="flex-1">
          <span className="sr-only">{t('Amount')}</span>
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            step={amountStep(currency)}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            aria-invalid={tooMuch}
          />
        </label>
        <Button disabled={!addable} onClick={() => add(given)}>
          {t('Add')}
        </Button>
      </div>
      {tooMuch && (
        <p className="text-sm text-destructive">
          {t('tender-too-much', 'Only cash can be more than what is left: {{left}}', {
            left: money(left, currency),
          })}
        </p>
      )}
      {notes.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {[exact, ...notes].map((value) => (
            <Button
              key={value}
              variant="outline"
              size="sm"
              onClick={() => add(fromAmountInput(String(value), currency))}
            >
              {money(fromAmountInput(String(value), currency), currency)}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
};

export const TenderList = ({
  tendered,
  currency,
  onRemove,
}: {
  tendered: Tender[];
  currency: string;
  onRemove: (id: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const money = useMoneyText();

  if (!tendered.length) return null;

  return (
    <ul className="divide-y rounded-md border">
      {tendered.map((tender) => (
        <li key={tender.id} className="flex items-center gap-2 py-1 pr-1 pl-3 text-sm">
          <span className="flex-1 font-medium">{label(tender.method)}</span>
          <span className="tabular-nums">{money(tender.amount, currency)}</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('Remove {{name}}', { name: label(tender.method) })}
            onClick={() => onRemove(tender.id)}
          >
            <IconX />
          </Button>
        </li>
      ))}
    </ul>
  );
};
