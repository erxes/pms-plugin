import { useMoneyText } from '~/lib/money.ts';

export const Due = ({
  label,
  amount,
  currency,
}: {
  label: string;
  amount: number;
  currency: string;
}) => {
  const money = useMoneyText();

  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-lg font-semibold tabular-nums">{money(amount, currency)}</span>
    </div>
  );
};
