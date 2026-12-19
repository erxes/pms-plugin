import type { Tx } from '#/db/client.ts';
import { fail } from '#/lib/errors.ts';
import { settingsFor } from '#/modules/settings/services/settings.ts';

/**
 * Refuses a refund, void or discount above the property's approval limit with `APPROVAL_REQUIRED`,
 * so the member asks another for it (`approval.request`). A limit of 0 needs no approval.
 */
export const assertWithinLimit = async (tx: Tx, propertyId: string, amount: number) => {
  const { approvalLimit } = await settingsFor(tx, propertyId);

  if (approvalLimit > 0 && amount > approvalLimit) {
    throw fail(
      'APPROVAL_REQUIRED',
      `Above the approval limit of ${approvalLimit}: ask for approval`,
      {
        limit: approvalLimit,
        amount,
      },
    );
  }
};
