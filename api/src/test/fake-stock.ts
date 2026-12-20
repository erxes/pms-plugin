import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { dataOf } from './fake-org-data.ts';

// Core's stock in memory, per organisation, as `stockMoves.replace` keeps it: each document's
// lines at its latest version, and balances as the sum of every document's lines.

interface Line {
  productId: string;
  branchId?: string;
  departmentId?: string;
  count?: number;
  soonOut?: number;
}

interface Doc {
  version: number;
  lines: Line[];
}

interface Stock {
  docs: Map<string, Doc>;
  /** Documents core applied, in order, with their result. */
  sends: { docType: string; docId: string; version: number; result: string }[];
}

const stocks = new Map<string, Stock>();

const stockOf = (org: string) => {
  const known = stocks.get(org);

  if (known) return known;

  const stock: Stock = { docs: new Map(), sends: [] };

  stocks.set(org, stock);

  return stock;
};

const spotOf = (line: Line) =>
  [line.productId, line.branchId ?? '', line.departmentId ?? ''].join('|');

/** A product's balance in a place: on hand, and reserved by open orders. */
const balanceAt = (stock: Stock, spot: string) => {
  const lines = [...stock.docs.values()].flatMap((doc) => doc.lines);
  const here = lines.filter((line) => spotOf(line) === spot);

  return {
    remainder: here.reduce((sum, line) => sum + (line.count ?? 0), 0),
    soonOut: here.reduce((sum, line) => sum + (line.soonOut ?? 0), 0),
  };
};

/** What `lines` take from each place: out and reserved, as a positive amount. */
const takenBy = (lines: Line[]) => {
  const taken = new Map<string, number>();

  for (const line of lines) {
    taken.set(
      spotOf(line),
      (taken.get(spotOf(line)) ?? 0) - (line.count ?? 0) + (line.soonOut ?? 0),
    );
  }

  return taken;
};

const replace =
  (org: string) =>
  async (input: {
    docType: string;
    docId: string;
    version: number;
    requireStock?: boolean;
    lines: Line[];
  }) => {
    if (dataOf(org).down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });

    const stock = stockOf(org);
    const key = `pms|${input.docType}|${input.docId}`;
    const old = stock.docs.get(key);

    const sent = (result: string) => {
      stock.sends.push({ ...input, result });

      return { result, data: [], moves: [] };
    };

    if (old && old.version >= input.version) {
      return sent(old.version === input.version ? 'unchanged' : 'stale');
    }

    stock.docs.set(key, { version: input.version, lines: input.lines });

    if (input.requireStock) {
      const before = takenBy(old?.lines ?? []);

      for (const [spot, taken] of takenBy(input.lines)) {
        const { remainder, soonOut } = balanceAt(stock, spot);

        if (taken > (before.get(spot) ?? 0) && remainder - soonOut < 0) {
          if (old) stock.docs.set(key, old);
          else stock.docs.delete(key);

          const [productId, branchId] = spot.split('|');

          throw new ORPCError('INSUFFICIENT_STOCK', {
            status: 409,
            data: { productId, branchId, remainder },
          });
        }
      }
    }

    return sent('applied');
  };

export const fakeStockMoves = (org: string) => ({ replace: replace(org) });

/** Core's balance of a product at a branch (and department): on hand and reserved. */
export const coreStock = (org: string, productId: string, branchId: string, departmentId = '') =>
  balanceAt(stockOf(org), [productId, branchId, departmentId].join('|'));

/** Goods that came in at a branch, as a receipt in another plugin would bring them. */
export const receiveInCore = (org: string, productId: string, branchId: string, count: number) => {
  stockOf(org).docs.set(`other|receipt|${randomUUID()}`, {
    version: 1,
    lines: [{ productId, branchId, count }],
  });
};

/** The document's lines in core, or undefined when core has none. */
export const coreStockDoc = (org: string, docType: string, docId: string) =>
  stockOf(org).docs.get(`pms|${docType}|${docId}`)?.lines;

/** Every document PMS sent core, with core's answer. */
export const stockSends = (org: string) => stockOf(org).sends;
