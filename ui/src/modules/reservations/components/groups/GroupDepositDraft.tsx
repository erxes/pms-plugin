import { Button, toAmountInput } from 'erxes-ui';
import { useMoneyText } from '~/lib/money.ts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { GroupQuote } from '@/reservations/types/groups.ts';
import { RowAmount } from '~/components/AmountRow.tsx';
import { Money } from '~/components/Cells.tsx';
import { depositSuggestion } from '@/reservations/utils/groupDeposit.ts';

/** The currency the rooms are priced in, once one has a price. */
export const quotedCurrency = (
  lines: { id: string }[],
  quotes: Record<string, GroupQuote | undefined>,
) => lines.map(({ id }) => quotes[id]?.currency).find(Boolean) ?? '';

/**
 * The group's deposit: the rate plans' deposits added up, which staff may change.
 * The typed amount stays while rooms change, until staff take the calculation back.
 */
export const GroupDepositDraft = ({
  lines,
  quotes,
}: {
  lines: { id: string; quantity: number }[];
  quotes: Record<string, GroupQuote | undefined>;
}) => {
  const { t } = useTranslation('pms');
  const money = useMoneyText();
  const [typed, setTyped] = useState<string | null>(null);
  const currency = quotedCurrency(lines, quotes);
  const { total, shares } = depositSuggestion(lines, quotes);
  const calculated = currency && total > 0 ? toAmountInput(total, currency) : '';

  return (
    <>
      <div className="flex flex-col gap-1 rounded-md bg-muted px-3 py-2 text-sm">
        <span className="font-semibold">
          {t('group-deposit-calculated', 'Calculated: {{amount}}', {
            amount: currency ? money(total, currency) : '—',
          })}
        </span>
        {shares.length > 0 && (
          <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
            {shares.map((share) => (
              <li key={share.id}>
                {share.label} × {share.quantity} ·{' '}
                <Money amount={share.total} currency={currency} /> →{' '}
                <Money amount={share.deposit} currency={currency} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <RowAmount
        label={t('Deposit required')}
        currency={currency}
        range="positive"
        name="depositRequired"
        required
        value={typed ?? calculated}
        onChange={(event) => setTyped(event.target.value)}
      />
      {typed !== null && typed !== calculated && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-end"
          onClick={() => setTyped(null)}
        >
          {t('Use the calculated amount')}
        </Button>
      )}
    </>
  );
};
