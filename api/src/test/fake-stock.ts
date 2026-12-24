import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { dataOf } from './fake-org-data.ts';

// Core's stock in memory, per organisation, as `stockMoves.replace` keeps it: each document's
// lines at its latest version, and balances as the sum of every document's lines. Expired and
// held lots stay on hand but are never available; once a named place holds goods, the empty place
// takes none in but what the same document took there.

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
  /** What sits in expired or held lots, by product and place. */
  unavailable: Map<string, number>;
  /** Documents core applied, in order, with their result. */
  sends: { docType: string; docId: string; version: number; result: string }[];
  /** The next send of a document finds a newer version already there. */
  outrun: boolean;
  /** What core refuses the next send with. */
  refusal: ORPCError<string, unknown> | null;
  /** How long core takes to answer a send, in ms; 0 answers at once. */
  slowMs: number;
  /** Core's stock can't be reached, whatever else answers. */
  down: boolean;
}

const stocks = new Map<string, Stock>();

const stockOf = (org: string) => {
  const known = stocks.get(org);

  if (known) return known;

  const stock: Stock = {
    docs: new Map(),
    unavailable: new Map(),
    sends: [],
    outrun: false,
    refusal: null,
    slowMs: 0,
    down: false,
  };

  stocks.set(org, stock);

  return stock;
};

const spotOf = (line: Line) =>
  [line.productId, line.branchId ?? '', line.departmentId ?? ''].join('|');

const sum = (lines: Line[], amount: (line: Line) => number | undefined) =>
  lines.reduce((total, line) => total + (amount(line) ?? 0), 0);

/** A product's balance in a place: on hand, reserved by open orders, and not for sale. */
const balanceAt = (stock: Stock, spot: string) => {
  const here = [...stock.docs.values()]
    .flatMap((doc) => doc.lines)
    .filter((line) => spotOf(line) === spot);

  return {
    remainder: sum(here, (line) => line.count),
    soonOut: sum(here, (line) => line.soonOut),
    unavailable: stock.unavailable.get(spot) ?? 0,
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

const emptyPlace = (line: Line) => !line.branchId && !line.departmentId;

/**
 * Core's 409 EMPTY_STOCK_PLACE: the document's own lines bring goods to the empty place, more than
 * before, while a named place holds some. Giving back what it took there is open.
 */
const refuseEmptyPlace = (stock: Stock, old: Line[], lines: Line[]) => {
  const out = (some: Line[]) => takenBy(some.map(({ soonOut: _reserved, ...line }) => line));
  const before = out(old.filter(emptyPlace));

  const brings = [...out(lines.filter(emptyPlace))].some(
    ([spot, taken]) => taken < 0 && taken < (before.get(spot) ?? 0),
  );

  const named = [...stock.docs.values()]
    .flatMap((doc) => doc.lines)
    .some((line) => !emptyPlace(line) && (line.count ?? 0) !== 0);

  if (brings && named) {
    throw new ORPCError('EMPTY_STOCK_PLACE', {
      status: 409,
      message: 'This organisation keeps stock at branches or departments; name one',
    });
  }
};

/** Core's 409 INSUFFICIENT_STOCK: the document takes more than is free where it takes more. */
const refuseShortage = (stock: Stock, old: Line[], lines: Line[]) => {
  const before = takenBy(old);

  for (const [spot, taken] of takenBy(lines)) {
    const { remainder, soonOut, unavailable } = balanceAt(stock, spot);

    if (taken > (before.get(spot) ?? 0) && remainder - soonOut - unavailable < 0) {
      const [productId, branchId, departmentId] = spot.split('|');

      return new ORPCError('INSUFFICIENT_STOCK', {
        status: 409,
        data: {
          productId,
          branchId: branchId || null,
          departmentId: departmentId || null,
          remainder,
        },
      });
    }
  }

  return null;
};

/** Waits `ms`, as a slow core does; the caller's `signal` gives up first, with its reason. */
const lag = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (!ms) {
      resolve();

      return;
    }

    const timer = setTimeout(resolve, ms);

    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
    });
  });

/** The balances of the places and products the lines move, as core answers a replace. */
const balancesOf = (stock: Stock, lines: Line[]) =>
  [...new Set(lines.map(spotOf))].map((spot) => {
    const [productId = '', branchId, departmentId] = spot.split('|');
    const { remainder, soonOut } = balanceAt(stock, spot);

    return {
      productId,
      branchId: branchId || null,
      departmentId: departmentId || null,
      remainder,
      soonIn: 0,
      soonOut,
      updatedAt: new Date().toISOString(),
    };
  });

const replace =
  (org: string) =>
  async (
    input: {
      docType: string;
      docId: string;
      version: number;
      requireStock?: boolean;
      lines: Line[];
    },
    options: { signal?: AbortSignal } = {},
  ) => {
    const stock = stockOf(org);

    if (dataOf(org).down || stock.down) {
      throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });
    }

    await lag(stock.slowMs, options.signal);

    const key = `pms|${input.docType}|${input.docId}`;
    const moved = [...(stock.docs.get(key)?.lines ?? []), ...input.lines];

    const sent = (result: string) => {
      stock.sends.push({ ...input, result });

      return { result, data: balancesOf(stock, moved), moves: [] };
    };

    const { refusal } = stock;

    if (refusal) {
      stock.refusal = null;

      throw refusal;
    }

    if (stock.outrun) {
      stock.outrun = false;
      stock.docs.set(key, {
        version: input.version + 1,
        lines: stock.docs.get(key)?.lines ?? [],
      });
    }

    const old = stock.docs.get(key);

    if (old && old.version >= input.version) {
      return sent(old.version === input.version ? 'unchanged' : 'stale');
    }

    refuseEmptyPlace(stock, old?.lines ?? [], input.lines);
    stock.docs.set(key, { version: input.version, lines: input.lines });

    const short = input.requireStock ? refuseShortage(stock, old?.lines ?? [], input.lines) : null;

    if (short) {
      if (old) stock.docs.set(key, old);
      else stock.docs.delete(key);

      throw short;
    }

    return sent('applied');
  };

const at = (wanted: string | undefined, id: string | undefined) =>
  wanted === undefined || (wanted === '_' ? !id : wanted === id);

/** A document's moves, at one place when asked (`_` for no branch or department). */
const list =
  (org: string) =>
  async (query: { docType: string; docId: string; branchId?: string; departmentId?: string }) => {
    const stock = stockOf(org);

    if (dataOf(org).down || stock.down) {
      throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });
    }

    const data = (stock.docs.get(`pms|${query.docType}|${query.docId}`)?.lines ?? []).filter(
      (line) => at(query.branchId, line.branchId) && at(query.departmentId, line.departmentId),
    );

    return { data, pageInfo: { hasNextPage: false, endCursor: null } };
  };

export const fakeStockMoves = (org: string) => ({ replace: replace(org), list: list(org) });

const named = (id: string) => (id === '_' ? '' : id);

/** Core's balances of the products at one place (`_` for no branch or department). */
export const fakeProductInventories = (org: string) => ({
  list: async (query: { productIds: string; branchId: string; departmentId: string }) => {
    const stock = stockOf(org);

    if (dataOf(org).down || stock.down) {
      throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });
    }

    const productIds = query.productIds.split(',');

    if (productIds.length > 100) throw new ORPCError('BAD_REQUEST', { status: 400 });

    const place = { branchId: named(query.branchId), departmentId: named(query.departmentId) };

    const kept = new Set(
      [...stock.docs.values()].flatMap(({ lines }) => lines).map((line) => spotOf(line)),
    );

    const data = productIds
      .filter((productId) => kept.has(spotOf({ productId, ...place })))
      .map((productId) => {
        const { remainder, soonOut, unavailable } = balanceAt(
          stock,
          spotOf({ productId, ...place }),
        );

        return {
          productId,
          branchId: place.branchId || null,
          departmentId: place.departmentId || null,
          remainder,
          soonIn: 0,
          soonOut,
          expired: Math.ceil(unavailable / 2),
          held: Math.floor(unavailable / 2),
        };
      });

    return { data };
  },
});

/** Core never got the document, as one from before PMS kept its stock in core. */
export const dropStockDoc = (org: string, docType: string, docId: string) => {
  stockOf(org).docs.delete(`pms|${docType}|${docId}`);
};

/** Core's balance of a product at a place: on hand, reserved, and in expired or held lots. */
export const coreStock = (org: string, productId: string, branchId = '', departmentId = '') =>
  balanceAt(stockOf(org), [productId, branchId, departmentId].join('|'));

/** Goods that came in at a place, as a receipt in another plugin would bring them. */
export const receiveInCore = (
  org: string,
  productId: string,
  branchId: string | null,
  count: number,
  departmentId: string | null = null,
) => {
  stockOf(org).docs.set(`other|receipt|${randomUUID()}`, {
    version: 1,
    lines: [
      {
        productId,
        ...(branchId ? { branchId } : {}),
        ...(departmentId ? { departmentId } : {}),
        count,
      },
    ],
  });
};

/** An open order in another plugin reserved `count` of what a branch has on hand. */
export const reserveInCore = (org: string, productId: string, branchId: string, count: number) => {
  stockOf(org).docs.set(`other|order|${randomUUID()}`, {
    version: 1,
    lines: [{ productId, branchId, soonOut: count }],
  });
};

/** `count` of what is on hand at a place sits in lots that expired or a member put on hold. */
export const expiredOrHeldInCore = (
  org: string,
  productId: string,
  branchId: string,
  count: number,
) => {
  const { unavailable } = stockOf(org);
  const spot = [productId, branchId, ''].join('|');

  unavailable.set(spot, (unavailable.get(spot) ?? 0) + count);
};

/** The next send of a document finds a newer send of it there first. */
export const outrunNextSend = (org: string) => {
  stockOf(org).outrun = true;
};

/** Core's stock can't be reached (`down`) or answers again. */
export const setStockDown = (org: string, down: boolean) => {
  stockOf(org).down = down;
};

/** Core takes `ms` to answer each send (0: at once again). */
export const setStockSlow = (org: string, ms: number) => {
  stockOf(org).slowMs = ms;
};

/** Core refuses the next send with `error`. */
export const refuseNextSend = (org: string, error: ORPCError<string, unknown>) => {
  stockOf(org).refusal = error;
};

/** The document's lines in core, or undefined when core has none. */
export const coreStockDoc = (org: string, docType: string, docId: string) =>
  stockOf(org).docs.get(`pms|${docType}|${docId}`)?.lines;

/** Every document PMS sent core, with core's answer. */
export const stockSends = (org: string) => stockOf(org).sends;
