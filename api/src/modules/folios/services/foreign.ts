import type { PluginMember } from '@erxes/plugin-sdk';
import { core } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { fail } from '#/lib/errors.ts';
import { convert } from '#/lib/money.ts';
import { settingsFor } from '#/modules/settings/services/settings.ts';
import { assertOpen, type FolioRow } from '../models/model.ts';
import { assertMethodOn, type ReceiptOptions, recordedFor, savePayment } from './record.ts';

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

export interface ForeignCash {
  currency: string;
  /** What the guest handed over, in that currency's minor units. */
  amount: number;
  /** Folio-currency change handed back. */
  change: number;
  reference: string;
  idempotencyKey?: string | undefined;
}

/**
 * Records cash in another currency at today's rate: the folio gets its worth less the change.
 * A repeated key returns the first payment before any rate is read, so it keeps its rate.
 */
export const recordForeignCash = async (
  tx: Tx,
  member: PluginMember,
  folio: FolioRow,
  { currency, amount, change, reference, idempotencyKey }: ForeignCash,
  options: ReceiptOptions = {},
) => {
  assertOpen(folio);

  const recorded = await recordedFor(tx, folio.id, idempotencyKey);

  if (recorded) return recorded;

  await assertMethodOn(tx, folio.propertyId, 'cash');

  const rate = await rateFor(tx, member.orgId, folio, currency);
  const worth = convert(amount, currency, rate, folio.currency);

  if (change >= worth) {
    throw fail('CHANGE_TOO_MUCH', 'The change must be less than the cash is worth', {
      max: worth - 1,
    });
  }

  return savePayment(
    tx,
    member,
    folio,
    {
      method: 'cash',
      amount: worth - change,
      reference,
      idempotencyKey,
      foreign: { currency, foreignAmount: amount, rate, changeGiven: change },
    },
    options,
  );
};
