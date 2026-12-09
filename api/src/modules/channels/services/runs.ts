import type { AriValue } from '#/db/schema/channels.ts';
import { addDays } from '#/lib/dates.ts';
import type { RateNight } from '../adapter.ts';
import type { Cell } from './ari.ts';

/** The fields of a night that differ from what the channel manager has. */
export const changesOf = (before: RateNight, now: RateNight): Partial<RateNight> => ({
  ...(before.rate === now.rate ? {} : { rate: now.rate }),
  ...(before.stopSell === now.stopSell ? {} : { stopSell: now.stopSell }),
  ...(before.closedToArrival === now.closedToArrival
    ? {}
    : { closedToArrival: now.closedToArrival }),
  ...(before.closedToDeparture === now.closedToDeparture
    ? {}
    : { closedToDeparture: now.closedToDeparture }),
  ...(before.minStay === now.minStay ? {} : { minStay: now.minStay }),
  ...(before.maxStay === now.maxStay ? {} : { maxStay: now.maxStay }),
});

type Fields = AriValue | Partial<RateNight>;

type Run<Of extends Fields> = Of & { externalId: string; from: string; to: string };

/** Field names count: a run of min stays never merges with a run of prices. */
const fieldsKey = (fields: Fields) =>
  JSON.stringify(Object.entries(fields).toSorted(([a], [b]) => a.localeCompare(b)));

/** Neighbouring nights of one room or rate whose `fieldsOf` match go as one run. */
export const runsOf = <Value extends AriValue, Of extends Fields>(
  cells: Cell<Value>[],
  fieldsOf: (cell: Cell<Value>) => Of,
): Run<Of>[] =>
  cells
    .reduce<{ run: Run<Of>; key: string }[]>((runs, cell) => {
      const fields = fieldsOf(cell);
      const key = fieldsKey(fields);
      const last = runs.at(-1);

      if (
        last &&
        last.run.externalId === cell.externalId &&
        addDays(last.run.to, 1) === cell.night &&
        last.key === key
      ) {
        last.run.to = cell.night;

        return runs;
      }

      runs.push({
        run: { ...fields, externalId: cell.externalId, from: cell.night, to: cell.night },
        key,
      });

      return runs;
    }, [])
    .map(({ run }) => run);
