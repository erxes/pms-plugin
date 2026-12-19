import { keepPreviousData, skipToken, useQuery } from '@tanstack/react-query';
import { fromAmountInput, toAmountInput } from 'erxes-ui';
import { useMoneyText } from '~/lib/money.ts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowAmount } from '~/components/AmountRow.tsx';
import { RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { orpc } from '~/orpc.ts';
import { changeOf } from '@/folios/utils/foreignCash.ts';

/**
 * Cash in a foreign currency: the amount the guest hands over, what it is worth at core's rate
 * for the day, and the change to give back in the folio's currency.
 */
export const ForeignCashRows = ({
  folioId,
  folioCurrency,
  currency,
  due,
}: {
  folioId: string;
  folioCurrency: string;
  currency: string;
  /** What the folio is owed, in its currency. */
  due: number;
}) => {
  const { t } = useTranslation('pms');
  const money = useMoneyText();
  const [typed, setTyped] = useState('');
  const amount = typed ? fromAmountInput(typed, currency) : 0;

  const quote = useQuery({
    ...orpc.payment.quote.queryOptions({
      input: amount > 0 ? { folioId, currency, amount } : skipToken,
    }),
    placeholderData: keepPreviousData,
  });

  const converted = amount > 0 ? quote.data?.converted : undefined;
  const change = converted === undefined ? 0 : changeOf(converted, due);

  return (
    <>
      <RowAmount
        label={t('Amount')}
        currency={currency}
        range="positive"
        name="amount"
        required
        onChange={(event) => setTyped(event.target.value)}
        hint={
          converted !== undefined && quote.data
            ? t('foreign-worth-hint', 'Worth {{worth}} at {{rate}}', {
                worth: money(converted, folioCurrency),
                rate: quote.data.rate,
              })
            : undefined
        }
      />
      <RowAmount
        // A new quote offers its own change; the desk can still type another.
        key={converted ?? 'none'}
        label={t('Change given')}
        currency={folioCurrency}
        name="change"
        defaultValue={toAmountInput(change, folioCurrency)}
        hint={t('foreign-change-hint', 'Given back in {{currency}}', { currency: folioCurrency })}
      />
    </>
  );
};

/** The currency cash comes in: the folio's own, or one the property takes. Shown only when it takes one. */
export const CashCurrencyRow = ({
  currency,
  foreign,
  onChange,
}: {
  currency: string;
  foreign: readonly string[];
  onChange: (currency: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const options = [currency, ...foreign];

  if (!foreign.length) return null;

  return (
    <RowSelect
      label={t('Currency')}
      icon={FIELD_ICONS.currency}
      name="currency"
      options={options}
      names={Object.fromEntries(options.map((code) => [code, code]))}
      defaultValue={currency}
      onChange={onChange}
    />
  );
};
