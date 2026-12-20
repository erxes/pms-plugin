import type { StockMoveLine } from '@erxes/core-contract';
import { enqueueJob, passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { core, STOCK_SYNC_JOB } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { fail } from '#/lib/errors.ts';
import { logger } from '#/runtime/logger.ts';
import { type Line, linesOf, StockDoc } from './lines.ts';

// Core keeps the stock (`stockMoves.replace`, core's decision 63). Each PMS record that sells
// goods is one document there, sent whole with a version that only grows: the database's clock
// in microseconds, read before the record's rows, so the latest send always wins. Every change
// queues the `stock_sync` job in its own transaction, which sends the document as saved until
// core has it.

/** A line with its place in core: its outlet's branch, and department or none. */
type Placed = Line & { outletId: string; branchId: string };

const isPlaced = (line: Line): line is Placed => line.outletId !== null && line.branchId !== null;

/** Refuses goods that have no place in core: no outlet, or an outlet without a branch. */
export const placedOrRefuse = (lines: Line[]): Placed[] =>
  lines.map((line) => {
    if (line.outletId === null) {
      throw fail(
        'STOCK_OUTLET_REQUIRED',
        `${line.name} is goods: pick the outlet it comes from, whose stock it takes`,
      );
    }

    if (!isPlaced(line)) {
      throw fail(
        'NO_STOCK_PLACE',
        `Pick a branch for ${line.outlet ?? ''} first: erxes keeps its stock there`,
        { outletId: line.outletId, outlet: line.outlet ?? '' },
      );
    }

    return line;
  });

/** The lines as core takes them: one per product and place, out below 0. */
const toCore = (lines: Placed[]): StockMoveLine[] => {
  const sums = new Map<string, StockMoveLine>();

  for (const line of lines) {
    const key = [line.productId, line.branchId, line.departmentId ?? ''].join('|');

    const sum = sums.get(key) ?? {
      productId: line.productId,
      branchId: line.branchId,
      ...(line.departmentId ? { departmentId: line.departmentId } : {}),
    };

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

/** The next version: the database's clock in microseconds. */
const versionNow = async (tx: Tx) =>
  Clock.parse(
    (
      await tx.execute(
        sql`select (extract(epoch from clock_timestamp()) * 1000000)::bigint as version`,
      )
    ).rows[0],
  ).version;

const Shortage = z.object({ productId: z.string() });

/** Core's refusal as the member should hear it. */
const refusalOf = (error: unknown, lines: Line[]) => {
  if (error instanceof ORPCError && error.code === 'INSUFFICIENT_STOCK') {
    const productId = Shortage.safeParse(error.data).data?.productId ?? '';
    const name = lines.find((line) => line.productId === productId)?.name ?? '';

    return fail('NO_STOCK', `Not enough stock: ${name}`, { productId, name });
  }

  if (error instanceof ORPCError && error.code === 'SCOPE_REQUIRED') {
    return fail('STOCK_ACCESS', 'Approve PMS’s access to stock in erxes, then try again');
  }

  return passCoreError('stock')(error);
};

/**
 * Sends core the document's lines at `version`. With `requireStock` core refuses the whole
 * document when it takes more than the outlet has free; the refusal names the goods.
 */
export const replaceInCore = async (
  orgId: string,
  doc: StockDoc,
  { version, lines, requireStock }: { version: number; lines: Placed[]; requireStock: boolean },
) => {
  try {
    return await core.forOrg(orgId).stockMoves.replace({
      ...doc,
      version,
      requireStock,
      lines: toCore(lines),
    });
  } catch (error) {
    throw refusalOf(error, lines);
  }
};

/** The document as saved now, with the version to send it at, read before its rows. */
export const savedDoc = async (tx: Tx, doc: StockDoc) => {
  const version = await versionNow(tx);

  return { version, lines: await linesOf(tx, doc) };
};

/**
 * The `stock_sync` job: sends the document as its rows make it now. Goods whose outlet lost its
 * branch since are left out and logged. Throws while core can't be reached, so core retries.
 */
export const sendDoc = async (orgId: string, raw: Record<string, unknown>) => {
  const doc = StockDoc.parse(raw);
  const { version, lines } = await withOrg(orgId, (tx) => savedDoc(tx, doc));
  const placed = lines.filter(isPlaced);

  if (placed.length < lines.length) {
    logger.warn(
      { orgId, doc, productIds: lines.filter((line) => !isPlaced(line)).map((l) => l.productId) },
      'goods without a place in core left out of their stock document',
    );
  }

  await replaceInCore(orgId, doc, { version, lines: placed, requireStock: false });

  return 1;
};

/**
 * The change in `tx` moved the document's goods: queues sending it once the change commits
 * (`runAt` later, for a reservation that lapses then).
 */
export const touchDoc = async (tx: Tx, doc: StockDoc, runAt?: Date) => {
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
