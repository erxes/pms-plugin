import { toAmountInput } from 'erxes-ui';

const STEPS = [1, 5, 10, 20, 50, 100];

/**
 * The notes a guest is likely to hand over for `due` (major units): it rounded up to the next
 * note of a few sizes, 21 780 → 22 000, 25 000, 30 000, 40 000, 50 000, 100 000.
 */
export const cashSuggestions = (due: number) => {
  if (due <= 0) return [];

  const unit = 10 ** Math.max(0, Math.floor(Math.log10(due)) - 1);

  return [...new Set(STEPS.map((step) => Math.ceil(due / (unit * step)) * unit * step))].filter(
    (value) => value > due,
  );
};

/**
 * An amount as a till's amount box shows it: major units with only the decimals it has,
 * 1 000 000 möngö → "10000", 1250 cents → "12.5", so a whole tugrik reads as one.
 */
export const typedAmount = (amount: number, currency: string) =>
  String(Number(toAmountInput(amount, currency)));
