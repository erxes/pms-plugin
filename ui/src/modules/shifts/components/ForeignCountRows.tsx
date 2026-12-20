import { fromAmountInput, toAmountInput } from 'erxes-ui';
import { useMoneyText } from '~/lib/money.ts';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { RowAmount } from '~/components/AmountRow.tsx';
import { text } from '~/lib/form.ts';
import { expectedIn } from '@/shifts/utils/foreignCounts.ts';

type Amount = { currency: string; amount: number };

/** The counts typed so far, by currency, as the member typed them. */
export type Typed = Record<string, string>;

const amountOf = (typed: string | undefined, currency: string) =>
  fromAmountInput(typed?.trim() || '0', currency);

/** The typed counts in minor units, leaving out the currencies not counted yet. */
export const countedOf = (typed: Typed) =>
  Object.fromEntries(
    Object.entries(typed)
      .filter(([, value]) => value.trim() !== '')
      .map(([currency, value]) => [currency, amountOf(value, currency)]),
  );

/** The open's foreign counts, one per currency. */
export const openingForeign = (currencies: readonly string[], typed: Typed) =>
  currencies.map((currency) => ({ currency, counted: amountOf(typed[currency], currency) }));

/** The close's foreign counts and what of each stays in the drawer. */
export const closingForeign = (currencies: readonly string[], typed: Typed, form: FormData) =>
  currencies.map((currency) => ({
    currency,
    counted: amountOf(typed[currency], currency),
    leftInDrawer: amountOf(text(form, `left-${currency}`), currency),
  }));

/**
 * A count for each foreign currency in the drawer, against what it should hold. At the close,
 * `left` gives each currency's float for the next shift.
 */
export const ForeignCountRows = ({
  currencies,
  held,
  typed,
  onTyped,
  left,
}: {
  currencies: readonly string[];
  held: readonly Amount[];
  typed: Typed;
  onTyped: (typed: Typed) => void;
  left?: readonly Amount[];
}) => {
  const { t } = useTranslation('pms');
  const money = useMoneyText();

  return currencies.map((currency) => (
    <Fragment key={currency}>
      <RowAmount
        label={t('foreign-counted', 'Counted {{currency}}', { currency })}
        currency={currency}
        name={`counted-${currency}`}
        required
        value={typed[currency] ?? ''}
        onChange={(event) => onTyped({ ...typed, [currency]: event.target.value })}
        hint={t('foreign-expected-hint', 'Expected {{amount}}', {
          amount: money(expectedIn(held, currency), currency),
        })}
      />
      {left && (
        <RowAmount
          label={t('foreign-left', '{{currency}} left in drawer', { currency })}
          currency={currency}
          name={`left-${currency}`}
          required
          max={typed[currency] || undefined}
          defaultValue={toAmountInput(
            Math.min(expectedIn(left, currency), expectedIn(held, currency)),
            currency,
          )}
        />
      )}
    </Fragment>
  ));
};
