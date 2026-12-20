import { type Tx, withOrg } from '#/db/client.ts';
import { fail } from '#/lib/errors.ts';
import { fromOutlets, replaceInCore, restoreDoc, touchDoc } from './documents.ts';
import { type Line, linesOf, sameLines, type StockDoc } from './lines.ts';

// A sale that must not oversell takes its goods in core before its own transaction commits, so
// two tills never sell the last bottle twice. The change runs once to learn what the document
// takes (rolled back), core takes it with `requireStock`, then the change runs for real and must
// come to the same lines. If that run fails, core gets the document back as saved.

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
 * adds none runs once.
 */
export const takeFirst = async <T>(
  orgId: string,
  doc: StockDoc,
  { goods, change }: { goods: (tx: Tx) => Promise<boolean>; change: (tx: Tx) => Promise<T> },
): Promise<T> => {
  if (!(await withOrg(orgId, goods))) return changeAndTouch(orgId, doc, change);

  const { before, after } = await plan(orgId, doc, change);

  if (sameLines(before, after)) return changeAndTouch(orgId, doc, change);

  await replaceInCore(orgId, doc, { lines: fromOutlets(after), requireStock: true });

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
