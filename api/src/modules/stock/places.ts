import { eq, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { outlets } from '#/db/schema/restaurant.ts';
import { fail, found } from '#/lib/errors.ts';

// A stock place is core's branch and department pair, taken whole (the accounting lead's rules):
// - neither is the empty place, the organisation's only one while nothing names a branch or a
//   department, so a small hotel sells without them;
// - once an outlet names a branch or a department, an outlet with neither waits for its place
//   and sells no goods until a member gives it one, as core takes no goods in at the empty place
//   then (`EMPTY_STOCK_PLACE`), only gives back what a document took there;
// - outlets may share a pair: they sell from one place's stock.
// A row that moves goods saves the pair its outlet had then, so moving an outlet moves only its
// goods from then on, and accounting posts each sale where its goods left. Goods sold before PMS
// kept its stock in core have no pair: they get their outlet's before they go (`unplaced.ts`).

/** One place in core's stock; both null is the organisation's only place. */
export interface Place {
  branchId: string | null;
  departmentId: string | null;
}

/** An outlet with no branch and no department while another outlet names one. */
export const waitsForPlace = sql<boolean>`(${outlets.branchId} is null and ${outlets.departmentId} is null and exists (select 1 from pms_outlets named where named.branch_id is not null or named.department_id is not null))`;

/**
 * The outlet's place now, for a row that saves it. Goods are refused at an outlet waiting for
 * its place (`NO_STOCK_PLACE`).
 */
export const placeAt = async (tx: Tx, outletId: string, { goods }: { goods: boolean }) => {
  const [outlet] = await tx
    .select({
      name: outlets.name,
      branchId: outlets.branchId,
      departmentId: outlets.departmentId,
      waits: waitsForPlace,
    })
    .from(outlets)
    .where(eq(outlets.id, outletId));

  const { name, branchId, departmentId, waits } = found(outlet, 'outlet');

  if (goods && waits) throw waitingRefusal(outletId, name);

  return { branchId, departmentId } satisfies Place;
};

/** Goods refused at an outlet that has no place of its own beside outlets that do. */
export const waitingRefusal = (outletId: string, outlet: string) =>
  fail(
    'NO_STOCK_PLACE',
    `Give ${outlet} a branch or department: with more than one place, each names one`,
    { outletId, outlet },
  );
