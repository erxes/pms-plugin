import { core } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { fail } from '#/lib/errors.ts';
import { settingsFor } from '#/modules/settings/services/settings.ts';

type Billed = { propertyId: string; currency: string };

/**
 * Today's rate from core's Settings › Exchange rates: how many units of the folio's currency one
 * unit of `currency` buys. Only a currency the property takes in cash has one; staff never type it.
 */
export const rateFor = async (tx: Tx, orgId: string, folio: Billed, currency: string) => {
  const { cashCurrencies } = await settingsFor(tx, folio.propertyId);

  if (!cashCurrencies.includes(currency)) {
    throw fail('CURRENCY_OFF', `This property does not take ${currency} in cash`, { currency });
  }

  const today = await core.forOrg(orgId).exchangeRates.getActiveRate({
    date: new Date().toISOString(),
    rateCurrency: currency,
    mainCurrency: folio.currency,
  });

  if (!today) {
    throw fail('NO_EXCHANGE_RATE', `Enter today's ${currency} rate in Settings › Exchange rates`, {
      currency,
    });
  }

  return today.rate;
};
