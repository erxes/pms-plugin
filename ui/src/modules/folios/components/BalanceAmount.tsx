import { cn } from 'erxes-ui';
import { Money } from '~/components/Cells.tsx';

/**
 * A folio's balance in its colour: red while the guest owes, green while the hotel holds the
 * guest's credit. `unsigned` drops the minus where a label already says the guest overpaid.
 */
export const BalanceAmount = ({
  balance,
  currency,
  unsigned = false,
  className,
}: {
  balance: number;
  currency: string;
  unsigned?: boolean;
  className?: string;
}) => (
  <span
    className={cn(
      'tabular-nums',
      balance > 0 && 'text-destructive-text',
      balance < 0 && 'text-success-text',
      className,
    )}
  >
    <Money amount={unsigned ? Math.abs(balance) : balance} currency={currency} />
  </span>
);
