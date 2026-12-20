import { formatMoney, formatter, toAmountInput } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

const TUGRIK = 'MNT';

/** Möngö per tugrik: amounts are kept in the currency's smallest unit. */
const MONGO = 100;

/**
 * An amount as people read it. Tugrik is written as Mongolians write it, in whole tugrik
 * ("8,260,000 ₮"): möngö is no longer in use, so an average or a tax share is rounded for show
 * while the amount keeps them. Other currencies keep erxes-ui's code and decimals ("USD 12.50").
 * The number and its sign never break apart.
 */
export const moneyText = (amount: number, currency: string, language: string) =>
  currency === TUGRIK
    ? `${formatter(language).number(Math.round(amount / MONGO) || 0)}\u00a0₮`
    : formatMoney(amount, currency, language);

/** `moneyText` in the UI's language. */
export const useMoneyText = () => {
  const { i18n } = useTranslation();

  return (amount: number, currency: string) => moneyText(amount, currency, i18n.language);
};

/**
 * An amount as a number field's value. Whole tugrik shows without möngö ("60000", not
 * "60000.00"); an amount that still has möngö keeps them, so paying it settles to zero.
 */
export const amountInput = (amount: number, currency: string) =>
  currency === TUGRIK && amount % MONGO === 0
    ? String(amount / MONGO)
    : toAmountInput(amount, currency);

/** An amount as a plain number for a CSV or a printed table, in whole tugrik as shown. */
export const amountNumber = (amount: number, currency: string) =>
  currency === TUGRIK ? Math.round(amount / MONGO) : Number(toAmountInput(amount, currency));

/** The sign written after an amount: ₮ for tugrik, the code for any other currency. */
export const currencySign = (currency: string) => (currency === TUGRIK ? '₮' : currency);
