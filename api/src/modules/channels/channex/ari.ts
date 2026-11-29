import { decimalAmount } from '@erxes/plugin-sdk/integrations';
import { z } from 'zod';
import type { Account, AvailabilityRun, RateRun, Refusal } from '../adapter.ts';
import { send } from './http.ts';

const Warning = z.object({
  date: z.string().nullish(),
  date_from: z.string().nullish(),
  date_to: z.string().nullish(),
  rate_plan_id: z.string().nullish(),
  room_type_id: z.string().nullish(),
  warning: z.unknown(),
});

const Pushed = z.object({
  meta: z.object({ warnings: z.array(Warning).nullish() }).nullish(),
});

/** Channex answers 200 and lists each value it would not store in `meta.warnings`. */
const refusalsOf = (answer: z.infer<typeof Pushed>): Refusal[] =>
  (answer.meta?.warnings ?? []).map((warning) => ({
    externalId: warning.rate_plan_id ?? warning.room_type_id ?? '',
    from: warning.date_from ?? warning.date ?? '',
    to: warning.date_to ?? warning.date ?? '',
    reason: JSON.stringify(warning.warning ?? 'refused').slice(0, 300),
  }));

export const pushAvailability = async (
  account: Account,
  externalPropertyId: string,
  runs: AvailabilityRun[],
) => {
  if (runs.length === 0) return [];

  const answer = await send(account, '/availability', Pushed, {
    method: 'POST',
    body: {
      values: runs.map((run) => ({
        property_id: externalPropertyId,
        room_type_id: run.externalId,
        date_from: run.from,
        date_to: run.to,
        availability: run.available,
      })),
    },
  });

  return refusalsOf(answer);
};

export const pushRates = async (
  account: Account,
  externalPropertyId: string,
  currency: string,
  runs: RateRun[],
) => {
  if (runs.length === 0) return [];

  const answer = await send(account, '/restrictions', Pushed, {
    method: 'POST',
    body: {
      values: runs.map((run) => ({
        property_id: externalPropertyId,
        rate_plan_id: run.externalId,
        date_from: run.from,
        date_to: run.to,
        ...(run.rate === null ? {} : { rate: decimalAmount(run.rate, currency) }),
        stop_sell: run.stopSell || run.rate === null,
        closed_to_arrival: run.closedToArrival,
        closed_to_departure: run.closedToDeparture,
        min_stay_arrival: Math.max(run.minStay, 1),
        max_stay: run.maxStay ?? 0,
      })),
    },
  });

  return refusalsOf(answer);
};
