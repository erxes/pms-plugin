import { formatMoney, formatter } from 'erxes-ui';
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
