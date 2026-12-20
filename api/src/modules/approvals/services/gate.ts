import { eq, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { folios } from '#/db/schema/folios.ts';
import { fail } from '#/lib/errors.ts';
import type { FolioRow } from '#/modules/folios/models/model.ts';
import { settingsFor } from '#/modules/settings/services/settings.ts';

const refuse = (limit: number, amount: number) =>
  fail('APPROVAL_REQUIRED', `Above the approval limit of ${limit}: ask for approval`, {
    limit,
    amount,
  });

/**
 * Refuses a refund, void or discount above the property's approval limit with `APPROVAL_REQUIRED`,
 * so the member asks another for it (`approval.request`). A limit of 0 needs no approval.
 */
export const assertWithinLimit = async (tx: Tx, propertyId: string, amount: number) => {
  const { approvalLimit } = await settingsFor(tx, propertyId);

  if (approvalLimit > 0 && amount > approvalLimit) throw refuse(approvalLimit, amount);
};

/**
 * Takes a refund, void or discount off a locked folio without an approval: refused when it and
 * what members took off the folio that way before pass the property's limit, so splitting one
 * into smaller ones still asks. What passes counts toward the next.
 */
export const takeOffWithinLimit = async (
  tx: Tx,
  folio: Pick<FolioRow, 'id' | 'propertyId' | 'unapprovedReduction'>,
  amount: number,
) => {
  const { approvalLimit } = await settingsFor(tx, folio.propertyId);

  if (approvalLimit > 0 && folio.unapprovedReduction + amount > approvalLimit) {
    throw refuse(approvalLimit, folio.unapprovedReduction + amount);
  }

  await tx
    .update(folios)
    .set({ unapprovedReduction: sql`${folios.unapprovedReduction} + ${amount}` })
    .where(eq(folios.id, folio.id));
};

/** Gives back what a refund core refused had taken off a folio. */
export const giveBack = async (tx: Tx, folioId: string, amount: number) => {
  await tx
    .update(folios)
    .set({ unapprovedReduction: sql`greatest(${folios.unapprovedReduction} - ${amount}, 0)` })
    .where(eq(folios.id, folioId));
};
