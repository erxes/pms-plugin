import type { ProductInventory, StockMoveLine } from '@erxes/core-contract';
import { coreAnswered, enqueueJob, passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { core, STOCK_SYNC_JOB } from '#/core.ts';
import { db, type Tx, withOrg } from '#/db/client.ts';
import { fail } from '#/lib/errors.ts';
import { logger } from '#/runtime/logger.ts';
import { type Shortfall, tellStockShort } from '#/modules/notifications/services/stock.ts';
import { type Line, linesOf, StockDoc } from './lines.ts';
import { waitingRefusal } from './places.ts';
import { COUNTER_WAIT_MS, placeUnsent } from './unplaced.ts';

// Core keeps the stock (`stockMoves.replace`, core's decision 63). Each PMS record that sells
// goods is one document there, sent whole with a version that only grows: the database's clock
// in microseconds, read before the record's rows, so the latest send always wins. Every change
// queues the `stock_sync` job in its own transaction, which sends the document as saved until
// core has it.

/** A line that names the outlet its goods come from. */
type Sold = Line & { outletId: string };

const sold = (line: Line): line is Sold => line.outletId !== null;

/** Refuses goods that name no outlet to take them from (a service with no kitchen outlet). */
export const fromOutlets = (lines: Line[]): Sold[] =>
  lines.map((line) => {
    if (!sold(line)) {
      throw fail(
        'STOCK_OUTLET_REQUIRED',
        `${line.name} is goods: pick the outlet it comes from, whose stock it takes`,
      );
    }

    return line;
  });

/** The place as core takes it: a field core gets only when set, both always from one pair. */
const placeOf = (line: Line) => ({
  ...(line.branchId ? { branchId: line.branchId } : {}),
  ...(line.departmentId ? { departmentId: line.departmentId } : {}),
});

/** The lines as core takes them: one per product and place, out below 0. */
const toCore = (lines: Sold[]): StockMoveLine[] => {
  const sums = new Map<string, StockMoveLine>();

  for (const line of lines) {
    const key = [line.productId, line.branchId ?? '', line.departmentId ?? ''].join('|');
    const sum = sums.get(key) ?? { productId: line.productId, ...placeOf(line) };

    sums.set(
      key,
      line.reserved
        ? { ...sum, soonOut: (sum.soonOut ?? 0) + line.quantity }
        : { ...sum, count: (sum.count ?? 0) - line.quantity },
    );
  }

  return [...sums.values()];
};

const Clock = z.object({ version: z.coerce.number().int() });

const clock = sql`select (extract(epoch from clock_timestamp()) * 1000000)::bigint as version`;

/** The next version: the database's clock in microseconds. */
const versionNow = async (tx: Tx | typeof db) =>
  Clock.parse((await tx.execute(clock)).rows[0]).version;

const Shortage = z.object({ productId: z.string() });

const Unit = z.object({ id: z.string() });

/** The outlet whose place core refused: the one naming the unit, else the first. */
const refusedOutlet = (data: unknown, lines: Sold[]) => {
  const id = Unit.safeParse(data).data?.id;

  const line =
    lines.find((one) => id !== undefined && (one.branchId === id || one.departmentId === id)) ??
    lines[0];

  return waitingRefusal(line?.outletId ?? '', line?.outlet ?? '');
};

/** Core's refusal as the member should hear it. */
const refusalOf = (error: unknown, lines: Sold[]) => {
  if (!(error instanceof ORPCError)) return passCoreError('stock')(error);

  if (error.code === 'INSUFFICIENT_STOCK') {
    const productId = Shortage.safeParse(error.data).data?.productId ?? '';
    const name = lines.find((line) => line.productId === productId)?.name ?? '';

    return fail('NO_STOCK', `Not enough stock: ${name}`, { productId, name });
  }

  if (error.code === 'EMPTY_STOCK_PLACE' || error.code === 'INVALID_STOCK_PLACE') {
    return refusedOutlet(error.data, lines);
  }

  if (error.code === 'SCOPE_REQUIRED') {
    return fail('STOCK_ACCESS', 'Approve PMS’s access to stock in erxes, then try again');
  }

  return passCoreError('stock')(error);
};

/** How often lines made now try again after a newer send of the document got there first. */
const STALE_TRIES = 3;

interface SendInput {
  version?: number;
  lines: Sold[];
  requireStock: boolean;
  /** A counter's sale: core gets `COUNTER_WAIT_MS` to answer each send. */
  atCounter?: boolean;
}

/**
 * Sends core the document's lines, throwing core's own refusal; answers core's answer. Lines
 * read at `version` are as old as it: a newer send that got there first stands. Lines made now
 * (no `version`) are the latest, so they go again at a newer version over a send that raced them.
 */
const send = async (
  orgId: string,
  doc: StockDoc,
  input: SendInput,
  tries = 1,
): Promise<{ result: string; data: ProductInventory[] }> => {
  const answer = await core.forOrg(orgId).stockMoves.replace(
    {
      ...doc,
      version: input.version ?? (await versionNow(db)),
      requireStock: input.requireStock,
      lines: toCore(input.lines),
    },
    input.atCounter ? { signal: AbortSignal.timeout(COUNTER_WAIT_MS) } : {},
  );

  if (answer.result === 'stale' && input.version === undefined && tries < STALE_TRIES) {
    return send(orgId, doc, input, tries + 1);
  }

  return answer;
};

/**
 * Sends core the lines made now. With `requireStock` core refuses the whole document when it
 * takes more than the place has free; the refusal names the goods. At a counter core gets a
 * short while: `unanswered` when it said nothing in time, so the sale goes on without it.
 */
export const replaceInCore = async (
  orgId: string,
  doc: StockDoc,
  input: { lines: Sold[]; requireStock: boolean; atCounter?: boolean },
): Promise<'taken' | 'unanswered'> => {
  try {
    await send(orgId, doc, input);

    return 'taken';
  } catch (error) {
    if (input.atCounter && !coreAnswered(error)) {
      logger.warn({ err: error, orgId, doc }, 'core did not answer; the counter sells on');

      return 'unanswered';
    }

    throw refusalOf(error, input.lines);
  }
};

/** Core's balances below 0 where the document takes goods: what each line's place is short. */
const shortfallsOf = (lines: Sold[], balances: ProductInventory[]): Shortfall[] =>
  balances.flatMap((row) => {
    const line = lines.find(
      (one) =>
        !one.reserved &&
        one.productId === row.productId &&
        (one.branchId ?? null) === row.branchId &&
        (one.departmentId ?? null) === row.departmentId,
    );

    const remainder = row.remainder ?? 0;

    return line && remainder < 0
      ? [
          {
            productId: line.productId,
            name: line.name,
            outletId: line.outletId,
            short: -remainder,
          },
        ]
      : [];
  });

/** The document as saved now, with the version to send it at, read before its rows. */
const savedDoc = async (tx: Tx, doc: StockDoc) => {
  const version = await versionNow(tx);

  return { version, lines: await linesOf(tx, doc) };
};

/** Core's refusals of a document as saved: no retry changes them. */
const FINAL_REFUSALS = new Set([
  'EMPTY_STOCK_PLACE',
  'INVALID_STOCK_PLACE',
  'INVALID_PRODUCT',
  'INVALID_REFERENCE',
  'SERIAL_IN_STOCK',
  'SERIAL_NUMBER_REQUIRED',
]);

/** `placed`: the goods with no place now left from the empty place, on the check they came from. */
const StockJob = StockDoc.extend({ placed: z.boolean().default(false) });

/**
 * The `stock_sync` job: sends the document as its rows make it now. Goods open since before PMS
 * kept its stock in core get their outlet's place first (`unplaced.ts`). Goods with no outlet never
 * took stock, so they are left out and logged. Core takes it below 0 (a counter sold while core
 * was out of reach, a minibar charge): the outlet's managers hear what each place is short.
 * Throws while core can't be reached, so core retries; a final refusal is logged once instead.
 */
export const sendDoc = async (orgId: string, raw: Record<string, unknown>) => {
  const { placed, ...doc } = StockJob.parse(raw);

  if (!placed) await placeUnsent(orgId, doc);

  const { version, lines } = await withOrg(orgId, (tx) => savedDoc(tx, doc));
  const kept = lines.filter(sold);

  if (kept.length < lines.length) {
    logger.warn(
      { orgId, doc, productIds: lines.filter((line) => !sold(line)).map((l) => l.productId) },
      'goods with no outlet left out of their stock document',
    );
  }

  try {
    const answer = await send(orgId, doc, { version, lines: kept, requireStock: false });

    if (answer.result === 'applied') {
      await tellStockShort(orgId, doc, shortfallsOf(kept, answer.data));
    }
  } catch (error) {
    if (!(error instanceof ORPCError && FINAL_REFUSALS.has(String(error.code)))) throw error;

    logger.error(
      { err: error, orgId, doc, version, lines: toCore(kept) },
      'core refused the stock document; no retry changes it',
    );
  }

  return 1;
};

/**
 * The change in `tx` moved the document's goods: queues sending it once the change commits
 * (`runAt` later, for a reservation that lapses then).
 */
export const touchDoc = async (tx: Tx, doc: z.input<typeof StockJob>, runAt?: Date) => {
  const { orgId } = z
    .object({ orgId: z.string() })
    .parse((await tx.execute(sql`select current_setting('app.org_id') as "orgId"`)).rows[0]);

  await enqueueJob(tx, {
    orgId,
    name: STOCK_SYNC_JOB,
    payload: doc,
    runAt,
    dedupeKey: `${doc.docType}:${doc.docId}:${String(await versionNow(tx))}`,
  });
};

/**
 * Core took a document's goods but PMS's change failed: sends it again as saved, so core gives
 * them back; queues the job when core can't be reached now.
 */
export const restoreDoc = async (orgId: string, doc: StockDoc) => {
  try {
    await sendDoc(orgId, doc);
  } catch (error) {
    logger.warn({ err: error, orgId, doc }, 'stock document not restored; its job restores it');
    await withOrg(orgId, (tx) => touchDoc(tx, doc));
  }
};
