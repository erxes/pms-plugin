import { NO_PLACE } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { core } from '#/core.ts';
import { inOrder } from '#/lib/sequence.ts';
import type { Place } from './places.ts';

/** Core takes 100 product ids a call. */
const PER_CALL = 100;

/**
 * What a place can still sell of each product: on hand less what open orders reserved and what
 * sits in expired or held lots, as core counts it when it refuses a sale. A product core keeps no
 * balance of there has 0.
 */
export const leftAt = async (orgId: string, place: Place, productIds: string[]) => {
  const ids = [...new Set(productIds)];
  const left = new Map(ids.map((id) => [id, 0]));

  const pages = Array.from({ length: Math.ceil(ids.length / PER_CALL) }, (_, page) =>
    ids.slice(page * PER_CALL, (page + 1) * PER_CALL),
  );

  await inOrder(pages, async (page) => {
    const { data } = await core
      .forOrg(orgId)
      .productInventories.list({
        productIds: page.join(','),
        branchId: place.branchId ?? NO_PLACE,
        departmentId: place.departmentId ?? NO_PLACE,
      })
      .catch(passCoreError('stock'));

    for (const { productId, remainder, soonOut, expired, held } of data) {
      left.set(productId, Math.max((remainder ?? 0) - (soonOut ?? 0) - expired - held, 0));
    }
  });

  return left;
};
