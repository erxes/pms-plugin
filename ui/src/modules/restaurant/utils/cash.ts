import { toAmountInput } from 'erxes-ui';

const STEPS = [1000, 5000, 10_000, 20_000];

/**
 * The amounts a cashier taps instead of typing for `due` (major units): the exact amount, then it
 * rounded up to the next 1 000, 5 000, 10 000 and 20 000, 23 500 → 24 000, 25 000, 30 000, 40 000.
 * A bill under 1 000 scales the steps down with it, so a 4.50 dollar bill offers 5, 10 and 20.
 */
export const quickAmounts = (due: number) => {
  if (due <= 0) return [];

  const scale = 10 ** Math.min(0, Math.floor(Math.log10(due)) - 3);
  const rounded = STEPS.map((step) => Math.ceil(due / (step * scale)) * step * scale);

  return [due, ...new Set(rounded.filter((value) => value > due))];
};

/**
 * An amount as a till's amount box shows it: major units with only the decimals it has,
 * 1 000 000 möngö → "10000", 1250 cents → "12.5", so a whole tugrik reads as one.
 */
export const typedAmount = (amount: number, currency: string) =>
  String(Number(toAmountInput(amount, currency)));
