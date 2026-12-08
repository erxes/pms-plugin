/** The currencies guests most often bring; a property turns on the ones it takes. */
const COMMON = ['CNY', 'EUR', 'GBP', 'JPY', 'KRW', 'RUB', 'USD'];

/** The foreign currencies a property can take in cash: the common ones and any it already takes. */
export const foreignChoices = (propertyCurrency: string, taken: readonly string[]) =>
  [...new Set([...COMMON, ...taken])]
    .filter((currency) => currency !== propertyCurrency)
    .toSorted();

/** The change to give back: what the cash is worth over what is due, in the folio's currency. */
export const changeOf = (converted: number, due: number) =>
  Math.max(0, converted - Math.max(due, 0));
