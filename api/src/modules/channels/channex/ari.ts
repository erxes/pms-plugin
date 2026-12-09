import { decimalAmount } from '@erxes/plugin-sdk/integrations';
import { z } from 'zod';
import type { Account, AvailabilityRun, PushAnswer, RateRun, Refusal } from '../adapter.ts';
import { send } from './http.ts';

const Warning = z.object({
  date: z.string().nullish(),
  date_from: z.string().nullish(),
  date_to: z.string().nullish(),
  rate_plan_id: z.string().nullish(),
  room_type_id: z.string().nullish(),
  warning: z.unknown(),
});

const Answer = z.object({
  data: z.array(z.object({ id: z.string() })).nullish(),
  meta: z.object({ warnings: z.array(Warning).nullish() }).nullish(),
});

const NOTHING: PushAnswer = { taskId: null, refusals: [] };

/**
 * Channex names the call's task in `data`, and lists each value it would not store in
 * `meta.warnings` while still answering 200.
 */
const pushedOf = (answer: z.infer<typeof Answer>): PushAnswer => ({
  taskId: answer.data?.[0]?.id ?? null,
  refusals: (answer.meta?.warnings ?? []).map((warning): Refusal => ({
    externalId: warning.rate_plan_id ?? warning.room_type_id ?? '',
    from: warning.date_from ?? warning.date ?? '',
    to: warning.date_to ?? warning.date ?? '',
    reason: JSON.stringify(warning.warning ?? 'refused').slice(0, 300),
  })),
});

export const pushAvailability = async (
  account: Account,
  externalPropertyId: string,
  runs: AvailabilityRun[],
) => {
  if (runs.length === 0) return NOTHING;

  const answer = await send(account, '/availability', Answer, {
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

  return pushedOf(answer);
};

/** Only the fields the run carries, so Channex sees a delta rather than a snapshot. */
const restrictionOf = (run: RateRun, currency: string) => ({
  ...(run.rate === undefined || run.rate === null
    ? {}
    : { rate: decimalAmount(run.rate, currency) }),
  ...(run.stopSell === undefined && run.rate !== null
    ? {}
    : { stop_sell: run.stopSell === true || run.rate === null }),
  ...(run.closedToArrival === undefined ? {} : { closed_to_arrival: run.closedToArrival }),
  ...(run.closedToDeparture === undefined ? {} : { closed_to_departure: run.closedToDeparture }),
  ...(run.minStay === undefined ? {} : { min_stay_arrival: Math.max(run.minStay, 1) }),
  ...(run.maxStay === undefined ? {} : { max_stay: run.maxStay ?? 0 }),
});

export const pushRates = async (
  account: Account,
  externalPropertyId: string,
  currency: string,
  runs: RateRun[],
) => {
  const values = runs.flatMap((run) => {
    const fields = restrictionOf(run, currency);

    return [
      {
        property_id: externalPropertyId,
        rate_plan_id: run.externalId,
        date_from: run.from,
        date_to: run.to,
        ...fields,
      },
    ];
  });

  if (values.length === 0) return NOTHING;

  const answer = await send(account, '/restrictions', Answer, {
    method: 'POST',
    body: { values },
  });

  return pushedOf(answer);
};
