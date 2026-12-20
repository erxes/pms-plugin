import { inArray } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { outlets } from '#/db/schema/restaurant.ts';
import { inOrder } from '#/lib/sequence.ts';
import { membersIn } from '#/modules/access/services/access.ts';
import { said } from '../utils/words.ts';
import { savedRules } from './queue.ts';
import { type Due, sendDue } from './send.ts';

const NOTICE = 'pms.stock.below_zero';

/** Goods a stock document took where core now has less than none: by how much. */
export interface Shortfall {
  productId: string;
  name: string;
  outletId: string;
  short: number;
}

/** The notice for each shortfall whose property has it on, with the outlet it names. */
const dueOf = (orgId: string, docKey: string, shortfalls: Shortfall[]) =>
  withOrg(orgId, async (tx) => {
    const named = await tx
      .select({ id: outlets.id, name: outlets.name, propertyId: outlets.propertyId })
      .from(outlets)
      .where(inArray(outlets.id, [...new Set(shortfalls.map((line) => line.outletId))]));

    const byId = new Map(named.map((outlet) => [outlet.id, outlet]));
    const due: Due[] = [];

    await inOrder(shortfalls, async ({ productId, name, outletId, short }) => {
      const outlet = byId.get(outletId);

      const rule =
        outlet && (await savedRules(tx, outlet.propertyId)).find((one) => one.notice === NOTICE);

      if (!outlet || !rule?.on) return;

      due.push({
        propertyId: outlet.propertyId,
        notice: NOTICE,
        rule,
        message: {
          ...said(
            'Stock below zero: {{product}} at {{outlet}}, {{short}} short',
            { product: name, outlet: outlet.name, short },
            'A sale took more than erxes had. Count the shelf and receive what is there.',
          ),
          entity: { entityType: 'property', entityId: outlet.propertyId },
          link: `/pms/outlets/${outlet.id}`,
          dedupeKey: `${NOTICE}:${docKey}:${productId}:${outlet.id}`,
        },
        people: [],
      });
    });

    return due;
  });

/** Who manages the outlet's stock: members who may change the property's outlets. */
const outletManagers = async (orgId: string, propertyId: string) =>
  (await membersIn(orgId, propertyId, { permission: PERMISSIONS.outletManage })).map(
    (member) => member.id,
  );

/**
 * A stock document left goods below 0 in core (a counter sold while core was out of reach, a
 * minibar charge): tells each outlet's managers which product, where and how many short, once
 * per document, product and outlet. The sale stands.
 */
export const tellStockShort = async (
  orgId: string,
  doc: { docType: string; docId: string },
  shortfalls: Shortfall[],
) => {
  if (!shortfalls.length) return;

  const due = await dueOf(orgId, `${doc.docType}:${doc.docId}`, shortfalls);

  await inOrder(due, async (item) => {
    const people = item.rule.responsible ? await outletManagers(orgId, item.propertyId) : [];

    await sendDue(orgId, { ...item, people }, null);
  });
};
