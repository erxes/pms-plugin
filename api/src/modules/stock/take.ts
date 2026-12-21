import { type Tx, withOrg } from '#/db/client.ts';
import { fail } from '#/lib/errors.ts';
import { fromOutlets, replaceInCore, restoreDoc, touchDoc } from './documents.ts';
import { type Line, linesOf, sameLines, type StockDoc } from './lines.ts';
import { placeUnsentNow } from './unplaced.ts';

// A sale that must not oversell takes its goods in core before its own transaction commits, so
// two tills never sell the last bottle twice. The change runs once to learn what the document
// takes (rolled back), core takes it with `requireStock`, then the change runs for real and must
// come to the same lines. If that run fails, core gets the document back as saved. A counter
// waits on core only briefly: when core says nothing in time, the sale is saved and its job
// sends the document, below 0 if it must. A guest's own order online waits for core's answer.

class Planned extends Error {
  readonly before: Line[];
  readonly after: Line[];

  constructor(before: Line[], after: Line[]) {
    super('planned');
    this.before = before;
    this.after = after;
  }
}

const plan = async <T>(
  orgId: string,
  doc: StockDoc,
  change: (tx: Tx) => Promise<T>,
): Promise<Planned> => {
  try {
    return await withOrg(orgId, async (tx) => {
      const before = await linesOf(tx, doc);

      await change(tx);

      throw new Planned(before, await linesOf(tx, doc));
    });
  } catch (error) {
    if (error instanceof Planned) return error;

    throw error;
  }
};

/** Runs `change` and queues its document's send: for changes that may count below 0. */
const changeAndTouch = <T>(orgId: string, doc: StockDoc, change: (tx: Tx) => Promise<T>) =>
  withOrg(orgId, async (tx) => {
    const result = await change(tx);

    await touchDoc(tx, doc);

    return result;
  });

/**
 * Runs `change`, which may add goods to the document: core takes them first and refuses goods
 * their place does not have free (`NO_STOCK`); an outlet waiting for its place refuses them
 * first (`NO_STOCK_PLACE`). A change that moves no goods never asks core, and one `goods` says
 * adds none runs once. `at` is who waits: a member at a `counter` sells on when core does not
 * answer in time; a guest `online` is refused while core can't be reached.
 */
export const takeFirst = async <T>(
  orgId: string,
  doc: StockDoc,
  {
    at,
    goods,
    change,
  }: {
    at: 'counter' | 'online';
    goods: (tx: Tx) => Promise<boolean>;
    change: (tx: Tx) => Promise<T>;
  },
): Promise<T> => {
  if (!(await withOrg(orgId, goods))) return changeAndTouch(orgId, doc, change);

  if (!(await placeUnsentNow(orgId, doc)) && at === 'counter') {
    return changeAndTouch(orgId, doc, change);
  }

  const { before, after } = await plan(orgId, doc, change);

  if (sameLines(before, after)) return changeAndTouch(orgId, doc, change);

  const taken = await replaceInCore(orgId, doc, {
    lines: fromOutlets(after),
    requireStock: true,
    atCounter: at === 'counter',
  });

  if (taken === 'unanswered') return changeAndTouch(orgId, doc, change);

  try {
    return await withOrg(orgId, async (tx) => {
      const result = await change(tx);

      if (!sameLines(await linesOf(tx, doc), after)) {
        throw fail('CHANGED_MEANWHILE', 'Someone changed this just now. Try again.');
      }

      await touchDoc(tx, doc);

      return result;
    });
  } catch (error) {
    await restoreDoc(orgId, doc);
    throw error;
  }
};
