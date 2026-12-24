import { IconX } from '@tabler/icons-react';
import { Button, cn, fromAmountInput } from 'erxes-ui';
import { useMoneyText } from '~/lib/money.ts';
import { useTranslation } from 'react-i18next';
import { useLabel } from '~/lib/format.ts';
import { quickAmounts, typedAmount } from '@/restaurant/utils/cash.ts';
import { keyedTender } from '@/restaurant/utils/pay.ts';
import { Keypad } from './Keypad.tsx';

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

/**
 * The amount handed over by one method, typed on the keypad: what is left until a key is pressed,
 * a note's worth at a tap for cash. Only cash may be more than what is left.
 */
export const KeyedEntry = ({
  method,
  typed,
  onTyped,
  left,
  currency,
}: {
  method: Exclude<Method, 'invoice'>;
  typed: string;
  onTyped: (typed: string) => void;
  left: number;
  currency: string;
}) => {
  const { t } = useTranslation('pms');
  const money = useMoneyText();
  const keyed = keyedTender(typed, method, left, currency);
  // Exact is what is left to the möngö, so paying it settles to zero; cash adds the round
  // notes above it, in whole tugrik, as the keypad types them.
  const [, ...notes] = method === 'cash' ? quickAmounts(Number(typedAmount(left, currency))) : [];

  return (
    <div className="flex flex-col gap-3">
      <output
        aria-label={t('Amount')}
        className={cn(
          'rounded-md border bg-background px-3 py-2 text-right text-2xl font-semibold tabular-nums',
          !typed && 'text-muted-foreground',
          keyed.tooMuch && 'border-destructive',
        )}
      >
        {money(keyed.given, currency)}
      </output>
      {keyed.tooMuch && (
        <p className="text-sm text-destructive">
          {t('tender-too-much', 'Only cash can be more than what is left: {{left}}', {
            left: money(left, currency),
          })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" aria-pressed={!typed} onClick={() => onTyped('')}>
          {money(left, currency)}
        </Button>
        {notes.map((value) => (
          <Button
            key={value}
            variant="outline"
            size="sm"
            aria-pressed={typed === String(value)}
            onClick={() => onTyped(String(value))}
          >
            {money(fromAmountInput(String(value), currency), currency)}
          </Button>
        ))}
      </div>
      <Keypad value={typed} onChange={onTyped} />
    </div>
  );
};

export const TenderList = ({
  tendered,
  currency,
  busy,
  onRemove,
}: {
  tendered: Tender[];
  currency: string;
  /** The tenders are on their way to the folio, so none may leave the list. */
  busy: boolean;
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
            disabled={busy}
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
