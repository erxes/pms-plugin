const STEPS = [1, 5, 10, 20, 50];

/**
 * The notes a guest is likely to hand over for `due` (major units): it rounded up to the next
 * note of a few sizes, 21 780 → 22 000, 25 000, 30 000, 50 000.
 */
export const cashSuggestions = (due: number) => {
  if (due <= 0) return [];

  const unit = 10 ** Math.max(0, Math.floor(Math.log10(due)) - 1);

  return [...new Set(STEPS.map((step) => Math.ceil(due / (unit * step)) * unit * step))].filter(
    (value) => value > due,
  );
};
